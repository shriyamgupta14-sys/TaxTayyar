// Generates demo marketplace reports in public/samples (fake data, valid formats).
// Run: node scripts/make-samples.mjs
import * as XLSX from "@e965/xlsx";
import { zipSync } from "fflate";
import fs from "node:fs";
import path from "node:path";

const OUT = path.join(process.cwd(), "public", "samples");
fs.mkdirSync(OUT, { recursive: true });

const CH = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
function gstin(base14) {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const p = CH.indexOf(base14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return base14 + CH[(36 - (sum % 36)) % 36];
}
const SELLER = gstin("27ABCDE1234F1Z");      // Maharashtra demo seller
const SELLER_KA = gstin("29ABCDE1234F1Z");   // same PAN, Karnataka (FBA warehouse)
const BUYER_KA = gstin("29PQRST6789K1Z");    // registered business buyer
const BUYER_MH = gstin("27LMNOP4321Q1Z");
console.log({ SELLER, SELLER_KA, BUYER_KA, BUYER_MH });

const csv = (rows) => rows.map((r) => r.map((c) => {
  const s = String(c ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}).join(",")).join("\n") + "\n";

/* ───── Amazon MTR (B2C + B2B rows) ───── */
const AH = ["Seller Gstin","Invoice Number","Invoice Date","Transaction Type","Order Id","Shipment Id","Shipment Date","Order Date","Shipment Item Id","Quantity","Item Description","Asin","Hsn/sac","Sku","Product Tax Code","Bill From City","Bill From State","Bill From Country","Bill From Postal Code","Ship From City","Ship From State","Ship From Country","Ship From Postal Code","Ship To City","Ship To State","Ship To Country","Ship To Postal Code","Invoice Amount","Tax Exclusive Gross","Total Tax Amount","Cgst Rate","Sgst Rate","Utgst Rate","Igst Rate","Compensatory Cess Rate","Principal Amount","Principal Amount Basis","Cgst Tax","Sgst Tax","Utgst Tax","Igst Tax","Compensatory Cess Tax","Shipping Amount","Shipping Amount Basis","Shipping Cgst Tax","Shipping Sgst Tax","Shipping Utgst Tax","Shipping Igst Tax","Item Promo Discount","Item Promo Discount Basis","Item Promo Tax","Tcs Cgst Rate","Tcs Cgst Amount","Tcs Sgst Rate","Tcs Sgst Amount","Tcs Utgst Rate","Tcs Utgst Amount","Tcs Igst Rate","Tcs Igst Amount","Warehouse Id","Fulfillment Channel","Payment Method Code","Credit Note No","Credit Note Date","Customer Bill To Gstid","Customer Ship To Gstid","Buyer Name"];
const r2 = (n) => Math.round(n * 100) / 100;
let ai = 0;
function amz({ seller = SELLER, inv, date, type = "Shipment", order, qty = 1, desc, hsn, shipTo, rate, gross, cn = "", cnDate = "", buyer = "", buyerName = "" }) {
  const intra = shipTo === "MAHARASHTRA" && seller === SELLER || shipTo === "KARNATAKA" && seller === SELLER_KA;
  const sign = type === "Refund" ? -1 : 1;
  const g = sign * gross, tax = r2(g * rate);
  const half = r2(tax / 2);
  ai++;
  return [seller, inv, date, type, order, `S${1000 + ai}`, date, date, `SI${5000 + ai}`, qty, desc, `B0${7000 + ai}X`, hsn, `SKU-${hsn}-${ai}`, "A_GEN_STANDARD", "PUNE", "MAHARASHTRA", "IN", "411001", "PUNE", "MAHARASHTRA", "IN", "411001", "CITY", shipTo, "IN", "560001",
    r2(g + tax), g, tax,
    intra ? rate / 2 : 0, intra ? rate / 2 : 0, 0, intra ? 0 : rate, 0,
    r2(g + tax), g, intra ? half : 0, intra ? r2(tax - half) : 0, 0, intra ? 0 : tax, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    intra ? 0.0025 : 0, intra ? r2(g * 0.0025) : 0, intra ? 0.0025 : 0, intra ? r2(g * 0.0025) : 0, 0, 0, intra ? 0 : 0.005, intra ? 0 : r2(g * 0.005),
    "BOM7", "AFN", "COD", cn, cnDate, buyer, buyer, buyerName];
}
const amazonRows = [
  AH,
  amz({ inv: "IN-BOM7-1001", date: "2026-11-02 10:12:44", order: "408-1111111-0000001", desc: "Cotton Kurta Set - Blue", hsn: "62114220", shipTo: "MAHARASHTRA", rate: 0.05, gross: 799 }),
  amz({ inv: "IN-BOM7-1002", date: "2026-11-03 18:40:02", order: "408-1111111-0000002", qty: 2, desc: "Cotton Kurta Set - Blue", hsn: "62114220", shipTo: "KARNATAKA", rate: 0.05, gross: 1598 }),
  amz({ inv: "IN-BOM7-1003", date: "2026-11-05 09:01:13", order: "408-1111111-0000003", desc: "Steel Water Bottle 1L", hsn: "73239390", shipTo: "DELHI", rate: 0.18, gross: 423.73 }),
  amz({ inv: "IN-BOM7-1004", date: "2026-11-08 14:22:51", order: "408-1111111-0000004", desc: "Steel Water Bottle 1L", hsn: "73239390", shipTo: "MAHARASHTRA", rate: 0.18, gross: 423.73 }),
  amz({ inv: "IN-BOM7-1005", date: "2026-11-11 11:11:11", order: "408-1111111-0000005", desc: "Cotton Kurta Set - Blue", hsn: "62114220", shipTo: "UTTAR PRADESH", rate: 0.05, gross: 799 }),
  amz({ inv: "IN-BOM7-1006", date: "2026-11-14 16:45:00", order: "408-1111111-0000006", desc: "Steel Water Bottle 1L", hsn: "73239390", shipTo: "KARNATAKA", rate: 0.18, gross: 847.46, qty: 2, buyer: BUYER_KA, buyerName: "Sharma Traders" }),
  amz({ inv: "IN-BOM7-1003", date: "2026-11-20 12:00:00", type: "Refund", order: "408-1111111-0000003", desc: "Steel Water Bottle 1L", hsn: "73239390", shipTo: "DELHI", rate: 0.18, gross: 423.73, cn: "CN-BOM7-201", cnDate: "2026-11-20 12:00:00" }),
  amz({ inv: "", date: "2026-11-21 08:00:00", type: "Cancel", order: "408-1111111-0000007", desc: "Cotton Kurta Set - Blue", hsn: "62114220", shipTo: "GUJARAT", rate: 0.05, gross: 0 }),
  amz({ seller: SELLER_KA, inv: "IN-BLR8-501", date: "2026-11-22 13:30:00", order: "408-1111111-0000008", desc: "Cotton Kurta Set - Blue", hsn: "62114220", shipTo: "KARNATAKA", rate: 0.05, gross: 799 }),
];
fs.writeFileSync(path.join(OUT, "amazon-mtr-b2c-nov-2026.csv"), csv(amazonRows));

/* ───── Flipkart Sales Report (xlsx) ───── */
const FH = ["Seller GSTIN","Order ID","Order Item ID","Product Title/Description","FSN","SKU","HSN Code","Event Type","Event Sub Type","Order Type","Fulfilment Type","Order Date","Order Approval Date ","Item Quantity","Order Shipped From (State)","Warehouse ID","Price before discount","Total Discount","Seller Share ","Bank Offer Share","Price after discount (Price before discount-Total discount)","Shipping Charges","Final Invoice Amount (Price after discount+Shipping Charges)","Type of tax","Taxable Value (Final Invoice Amount -Taxes)","CST Rate","CST Amount","VAT Rate","VAT Amount","Luxury Cess Rate","Luxury Cess Amount","IGST Rate","IGST Amount","CGST Rate","CGST Amount","SGST Rate (or UTGST as applicable)","SGST Amount (Or UTGST as applicable)","TCS IGST Rate","TCS IGST Amount","TCS CGST Rate","TCS CGST Amount","TCS SGST Rate","TCS SGST Amount","Total TCS Deducted","Buyer Invoice ID","Buyer Invoice Date","Buyer Invoice Amount ","Customer's Billing Pincode","Customer's Billing State","Customer's Delivery Pincode","Customer's Delivery State","Usual Price","Is Shopsy Order?","TDS Rate","TDS Amount","IRN","Business Name","Business GST Number","Beneficiary Name","IMEI"];
let fi = 0;
function fk({ ev, sub, inv, date, qty = 1, title, hsn, state, rate, taxable, bizName = "", bizGst = "" }) {
  fi++;
  const intra = state === "Maharashtra";
  const neg = sub === "Return" || sub === "Cancellation" ? -1 : 1;
  const tv = neg * taxable, tax = r2(tv * rate / 100), half = r2(tax / 2);
  const final = r2(tv + tax);
  return [SELLER, `OD12345678900${fi}`, `2234567890${fi}`, title, `FSN${fi}`, `SKU-F-${fi}`, hsn, ev, sub, "Prepaid", "Seller Smart", date, date, neg * qty, "Maharashtra", "WH-PNQ", final, 0, 0, 0, final, 0, final, intra ? "Intra-State" : "Inter-State", tv, 0, 0, 0, 0, 0, 0,
    intra ? 0 : rate, intra ? 0 : tax, intra ? rate / 2 : 0, intra ? half : 0, intra ? rate / 2 : 0, intra ? r2(tax - half) : 0,
    0.5, 0, 0.25, 0, 0.25, 0, 0, inv, date.slice(0, 10), final, "400001", state, "400001", state, final, "false", 0.1, 0, "", bizName, bizGst, "", ""];
}
const flipRows = [
  FH,
  fk({ ev: "Sale", sub: "Sale", inv: "FAAB1F2600011", date: "2026-11-04 10:00:00", title: "Cotton Kurta Set - Blue", hsn: "62114220", state: "Maharashtra", rate: 5, taxable: 761.9 }),
  fk({ ev: "Sale", sub: "Sale", inv: "FAAB1F2600012", date: "2026-11-06 12:00:00", title: "Steel Water Bottle 1L", hsn: "73239390", state: "Tamil Nadu", rate: 18, taxable: 423.73 }),
  fk({ ev: "Sale", sub: "Sale", inv: "FAAB1F2600013", date: "2026-11-09 15:30:00", qty: 3, title: "Cotton Kurta Set - Blue", hsn: "62114220", state: "West Bengal", rate: 5, taxable: 2285.71 }),
  fk({ ev: "Sale", sub: "Sale", inv: "FAAB1F2600014", date: "2026-11-12 09:45:00", title: "Steel Water Bottle 1L", hsn: "73239390", state: "Maharashtra", rate: 18, taxable: 847.46, qty: 2, bizName: "Patil Enterprises", bizGst: BUYER_MH }),
  fk({ ev: "Return", sub: "Return", inv: "FAAB1F2600013", date: "2026-11-18 11:00:00", title: "Cotton Kurta Set - Blue", hsn: "62114220", state: "West Bengal", rate: 5, taxable: 761.9 }),
];
const fwb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(fwb, XLSX.utils.aoa_to_sheet([["Flipkart Seller Hub — Sales Report"], ["Ye report Sales Report tab me hai."]]), "Help");
XLSX.utils.book_append_sheet(fwb, XLSX.utils.aoa_to_sheet(flipRows), "Sales Report");
XLSX.utils.book_append_sheet(fwb, XLSX.utils.aoa_to_sheet([["Order ID", "Order Item ID", "Credit Note ID", "Amount"], ["OD1", "22", "CN1", 10]]), "Cash Back Report");
fs.writeFileSync(path.join(OUT, "flipkart-sales-report-nov-2026.xlsx"), XLSX.write(fwb, { type: "buffer", bookType: "xlsx" }));

/* ───── Meesho GST report (zip of tcs_sales + tcs_sales_return) ───── */
const MH = ["identifier","sup_name","gstin","sub_order_num","order_date","hsn_code","quantity","gst_rate","total_taxable_sale_value","tax_amount","total_invoice_value","taxable_shipping","end_customer_state_new","enrollment_no","financial_year","month_number","supplier_id"];
let mi = 0;
function ms({ date, hsn, qty = 1, rate, taxable, state, ret = false }) {
  mi++;
  const tax = r2(taxable * rate / 100);
  const row = ["", "Demo Fashion House", SELLER, `1234567890${mi}_1`, date, hsn, qty, rate, taxable, tax, r2(taxable + tax), 0, state, "", "2026-27", 11, 98765];
  if (ret) row.push(date);
  return row;
}
const mSales = [MH,
  ms({ date: "2026-11-01", hsn: "62114220", rate: 5, taxable: 380.95, state: "Maharashtra" }),
  ms({ date: "2026-11-02", hsn: "62114220", rate: 5, taxable: 380.95, state: "Bihar" }),
  ms({ date: "2026-11-07", hsn: "62114220", qty: 2, rate: 5, taxable: 761.9, state: "Rajasthan" }),
  ms({ date: "2026-11-15", hsn: "73239390", rate: 18, taxable: 338.98, state: "Maharashtra" }),
];
const mRet = [[...MH, "cancel_return_date"],
  ms({ date: "2026-11-19", hsn: "62114220", rate: 5, taxable: 380.95, state: "Bihar", ret: true }),
];
const toXlsx = (rows, name) => XLSX.write((() => { const w = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet(rows), name); return w; })(), { type: "buffer", bookType: "xlsx" });
const zip = zipSync({
  "tcs_sales.xlsx": new Uint8Array(toXlsx(mSales, "tcs_sales")),
  "tcs_sales_return.xlsx": new Uint8Array(toXlsx(mRet, "tcs_sales_return")),
});
fs.writeFileSync(path.join(OUT, "meesho-gst-report-nov-2026.zip"), zip);

/* ───── Generic template (own website / other marketplaces) ───── */
const GH = ["invoice_no","invoice_date","type","seller_gstin","buyer_gstin","buyer_name","place_of_supply","hsn","description","qty","gst_rate","taxable_value","igst","cgst","sgst","cess","order_id"];
const gen = [GH,
  ["WEB/26-27/0451", "05-11-2026", "sale", SELLER, "", "", "Gujarat", "62114220", "Cotton Kurta Set - Blue", 1, 5, 761.9, 38.1, 0, 0, 0, "W-9001"],
  ["WEB/26-27/0452", "09-11-2026", "sale", SELLER, "", "", "Maharashtra", "73239390", "Steel Water Bottle 1L", 1, 18, 423.73, 0, 38.14, 38.14, 0, "W-9002"],
  ["WEB/26-27/0453", "21-11-2026", "sale", SELLER, BUYER_KA, "Sharma Traders", "Karnataka", "73239390", "Steel Water Bottle 1L", 10, 18, 4237.29, 762.71, 0, 0, 0, "W-9003"],
];
fs.writeFileSync(path.join(OUT, "generic-template.csv"), csv(gen));
fs.writeFileSync(path.join(OUT, "generic-template-blank.csv"), csv([GH]));
fs.writeFileSync(path.join(OUT, "demo-ids.json"), JSON.stringify({ SELLER, SELLER_KA, BUYER_KA, BUYER_MH }, null, 2));
console.log("samples written to", OUT, fs.readdirSync(OUT));
