export const fieldNames: Record<string, string> = {
  ordernumber: "Order number", orderdate: "Order date", productline: "Product line",
  customername: "Customer name", yearid: "Year", orderid: "Order ID", orderstatus: "Order status",
  qtrid: "Quarter", monthid: "Month", orderlinenumber: "Order line number",
  quantityordered: "Quantity ordered", priceeach: "Unit price", dealsize: "Deal size",
};

export function columnLabel(label: string) {
  const known = fieldNames[label.toLowerCase().replace(/[ _-]/g, "")];
  if (typeof known === "string") return known;
  const words = label.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
  if (/^[A-Z0-9 ]{5,}$/.test(words)) return words.charAt(0) + words.slice(1).toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
