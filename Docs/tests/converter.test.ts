import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildGstr1, buildWorkbook, parseSheets, readWorkbookBytes, stateCode, gstinChecksumOk } from "@/lib/gst";
import { toDdMmYyyy, normRate } from "@/lib/gst/utils";
import * as XLSX from "@e965/xlsx";

const S = path.join(__dirname, "..", "public", "samples");
const ids = JSON.parse(fs.readFileSync(path.join(S, "demo-ids.json"), "utf8"));
const load = (f: string) => parseSheets(readWorkbookBytes(f, new Uint8Array(fs.readFileSync(path.join(S, f)))));
const opts = { gstin: ids.SELLER, fp: "112026", eco: {}, hsnDigits: 4 as const };

describe("helpers", () => {
  it("parses Indian and ISO dates", () => {
    expect(toDdMmYyyy("2026-11-02 10:12:44")).toBe("02-11-2026");
    expect(toDdMmYyyy("2026-11-02T10:12:44+05:30")).toBe("02-11-2026");
    expect(toDdMmYyyy("05/11/2026")).toBe("05-11-2026");
    expect(toDdMmYyyy("5-Nov-26")).toBe("05-11-2026");
    expect(toDdMmYyyy("Nov 5, 2026")).toBe("05-11-2026");
    expect(toDdMmYyyy(46331)).toBe("05-11-2026"); // Excel serial
  });
  it("maps state names in all styles", () => {
    expect(stateCode("MAHARASHTRA")).toBe("27");
    expect(stateCode("Tamil Nadu")).toBe("33");
    expect(stateCode("ORISSA")).toBe("21");
    expect(stateCode("NEW DELHI")).toBe("07");
    expect(stateCode("Andaman & Nicobar Islands")).toBe("35");
    expect(stateCode("27-Maharashtra")).toBe("27");
    expect(stateCode("Dadra & Nagar Haveli")).toBe("26");
    expect(stateCode("Jammu & Kashmir")).toBe("01");
  });
  it("normalises GST rates", () => {
    expect(normRate(0.18)).toBe(18);
    expect(normRate("5%")).toBe(5);
    expect(normRate(0.025, false)).toBe(2.5); // CGST half-rate must not snap to 3
    expect(normRate(17.99)).toBe(18);
  });
  it("validates GSTIN checksum", () => {
    expect(gstinChecksumOk(ids.SELLER)).toBe(true);
    expect(gstinChecksumOk(ids.SELLER.slice(0, 14) + "9")).toBe(false);
  });
});

describe("Amazon MTR", () => {
  const { parsed } = load("amazon-mtr-b2c-nov-2026.csv");
  const res = buildGstr1(parsed.flatMap((p) => p.txns), opts);

  it("detects platform and skips cancel rows", () => {
    expect(parsed[0].platform).toBe("amazon");
    expect(parsed[0].skipped).toBe(1);
    expect(parsed[0].gstins.sort()).toEqual([ids.SELLER, ids.SELLER_KA].sort());
  });
  it("excludes the other GSTIN's rows", () => {
    expect(res.excludedOtherGstin).toBe(1);
  });
  it("builds B2B for the registered buyer", () => {
    expect(res.json.b2b).toHaveLength(1);
    const inv = res.json.b2b![0].inv[0];
    expect(res.json.b2b![0].ctin).toBe(ids.BUYER_KA);
    expect(inv).toMatchObject({ inum: "IN-BOM7-1006", idt: "14-11-2026", pos: "29", val: 1000 });
    expect(inv.itms[0].itm_det).toMatchObject({ rt: 18, txval: 847.46, iamt: 152.54 });
  });
  it("nets the refund into B2CS and drops the zero group", () => {
    const b2cs = res.json.b2cs!;
    const find = (pos: string, rt: number) => b2cs.find((r) => r.pos === pos && r.rt === rt);
    expect(find("27", 5)).toMatchObject({ sply_ty: "INTRA", txval: 799, camt: 19.98, samt: 19.98 });
    expect(find("27", 18)).toMatchObject({ sply_ty: "INTRA", txval: 423.73 });
    expect(find("29", 5)).toMatchObject({ sply_ty: "INTER", txval: 1598, iamt: 79.9 });
    expect(find("09", 5)).toMatchObject({ sply_ty: "INTER", txval: 799, iamt: 39.95 });
    expect(find("07", 18)).toBeUndefined();
  });
  it("splits HSN into B2B and B2C", () => {
    expect(res.json.hsn.hsn_b2b).toEqual([
      expect.objectContaining({ hsn_sc: "73239390", rt: 18, qty: 2, txval: 847.46, iamt: 152.54, uqc: "NOS" }),
    ]);
    const kurta = res.json.hsn.hsn_b2c!.find((h) => h.hsn_sc === "62114220")!;
    expect(kurta).toMatchObject({ rt: 5, qty: 4, txval: 3196 });
    const bottle = res.json.hsn.hsn_b2c!.find((h) => h.hsn_sc === "73239390")!;
    expect(bottle).toMatchObject({ qty: 1, txval: 423.73 });
    expect(Object.keys(kurta)[0]).toBe("hsn_sc");
  });
  it("creates document series for invoices and credit notes", () => {
    const det = res.json.doc_issue!.doc_det;
    expect(det[0]).toMatchObject({ doc_num: 1, docs: [{ num: 1, from: "IN-BOM7-1001", to: "IN-BOM7-1006", totnum: 6, cancel: 0, net_issue: 6 }] });
    expect(det[1]).toMatchObject({ doc_num: 5, docs: [{ from: "CN-BOM7-201", to: "CN-BOM7-201", totnum: 1 }] });
  });
  it("HSN totals equal B2B + B2CS totals", () => {
    const hsn = [...res.json.hsn.hsn_b2b, ...res.json.hsn.hsn_b2c!].reduce((s, h) => s + h.txval, 0);
    const b2b = res.json.b2b!.flatMap((c) => c.inv.flatMap((i) => i.itms)).reduce((s, i) => s + i.itm_det.txval, 0);
    const b2cs = res.json.b2cs!.reduce((s, r) => s + r.txval, 0);
    expect(hsn).toBeCloseTo(b2b + b2cs, 2);
  });
  it("warns about missing ECO GSTIN for Table 14", () => {
    expect(res.json.supeco).toBeUndefined();
    expect(res.issues.some((i) => i.message.includes("Table 14"))).toBe(true);
  });
});

describe("Flipkart sales report (xlsx)", () => {
  const { parsed, unknown } = load("flipkart-sales-report-nov-2026.xlsx");
  it("uses only the Sales Report sheet", () => {
    expect(parsed).toHaveLength(1);
    expect(parsed[0].sheet).toBe("Sales Report");
    expect(unknown.length).toBeGreaterThan(0);
  });
  const res = buildGstr1(parsed[0].txns, opts);
  it("builds intra-state B2B with CGST/SGST", () => {
    const inv = res.json.b2b![0].inv[0];
    expect(res.json.b2b![0].ctin).toBe(ids.BUYER_MH);
    expect(inv.pos).toBe("27");
    expect(inv.itms[0].itm_det).toMatchObject({ rt: 18, txval: 847.46, camt: 76.27, samt: 76.27 });
    expect(inv.itms[0].itm_det.iamt).toBeUndefined();
  });
  it("nets the West Bengal return", () => {
    const wb = res.json.b2cs!.find((r) => r.pos === "19")!;
    expect(wb.txval).toBeCloseTo(2285.71 - 761.9, 2);
    expect(wb.sply_ty).toBe("INTER");
  });
});

describe("Meesho zip", () => {
  const { parsed } = load("meesho-gst-report-nov-2026.zip");
  it("reads both files inside the zip and marks returns", () => {
    expect(parsed).toHaveLength(2);
    const ret = parsed.find((p) => /return/.test(p.file))!;
    expect(ret.txns.every((t) => t.kind === "credit" && t.taxable < 0)).toBe(true);
  });
  it("splits CGST/SGST so halves add back to the report's tax", () => {
    const mh = parsed.flatMap((p) => p.txns).find((t) => t.pos === "27" && t.rate === 5)!;
    expect([mh.cgst, mh.sgst]).toEqual([9.53, 9.52]); // tax 19.05 in report
  });
  it("adds ECO entry to Table 14 when GSTIN given", () => {
    const res = buildGstr1(parsed.flatMap((p) => p.txns), { ...opts, eco: { meesho: "27AABCF1234M1ZX" } });
    // invalid checksum is still format-valid; cleanGstin checks format
    expect(res.json.supeco?.clttx[0]).toMatchObject({ etin: "27AABCF1234M1ZX", suppval: 1481.83 });
    expect(res.json.b2cs!.find((r) => r.pos === "10")).toBeUndefined(); // Bihar sale fully returned
  });
});

describe("Generic template + combined run", () => {
  const all = ["amazon-mtr-b2c-nov-2026.csv", "flipkart-sales-report-nov-2026.xlsx", "meesho-gst-report-nov-2026.zip", "generic-template.csv"].flatMap((f) => load(f).parsed);
  const res = buildGstr1(all.flatMap((p) => p.txns), { ...opts, eco: { amazon: "27AAAAA0000A1Z5", flipkart: "27BBBBB0000B1Z5", meesho: "27CCCCC0000C1Z5" } });
  it("combines all platforms", () => {
    expect(Object.keys(res.byPlatform).sort()).toEqual(["Amazon", "Flipkart", "Generic template", "Meesho"]);
    expect(res.json.supeco!.clttx).toHaveLength(3);
    expect(res.json.b2b!.map((c) => c.ctin).sort()).toEqual([ids.BUYER_KA, ids.BUYER_MH].sort());
    expect(res.json.b2b!.find((c) => c.ctin === ids.BUYER_KA)!.inv).toHaveLength(2);
  });
  it("produces valid top-level JSON", () => {
    const j = res.json;
    expect(Object.keys(j).slice(0, 4)).toEqual(["gstin", "fp", "version", "hash"]);
    expect(j.fp).toMatch(/^(0[1-9]|1[0-2])\d{4}$/);
    for (const c of j.b2b!) for (const i of c.inv) expect(i.idt).toMatch(/^\d{2}-\d{2}-\d{4}$/);
    expect(JSON.stringify(j)).not.toMatch(/NaN|undefined|null/);
  });
  it("writes an Excel workbook with all sheets", () => {
    const bytes = buildWorkbook(res, { appName: "Test" });
    const wb = XLSX.read(bytes, { type: "array" });
    expect(wb.SheetNames).toEqual(["Summary", "b2b", "b2cl", "b2cs", "cdnr", "hsn(b2b)", "hsn(b2c)", "docs", "eco (Table 14)", "Checks", "All rows"]);
  });
  it("puts big inter-state B2C invoices in B2CL", () => {
    const big = all.flatMap((p) => p.txns).map((t) => ({ ...t }));
    big.push({ ...big[0], docNo: "BIG-1", pos: "24", taxable: 150000, igst: 27000, cgst: 0, sgst: 0, buyerGstin: "", kind: "invoice", sellerGstin: ids.SELLER, rate: 18 });
    const r = buildGstr1(big, opts);
    expect(r.json.b2cl![0]).toMatchObject({ pos: "24", inv: [{ inum: "BIG-1", val: 177000 }] });
  });
});
