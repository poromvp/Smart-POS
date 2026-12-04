export type TableArea = "Tầng 1" | "Tầng 2" | "Khu VIP";

export interface TableAreaDefinition {
  name: TableArea;
  tableNumbers: number[];
}

export const TABLE_AREAS: TableAreaDefinition[] = [
  { name: "Tầng 1", tableNumbers: [1, 2, 3, 4, 5, 6, 7, 8] },
  { name: "Tầng 2", tableNumbers: [9, 10, 11, 12, 13, 14, 15, 16] },
  { name: "Khu VIP", tableNumbers: [17, 18, 19, 20] },
];

export const ALL_TABLE_NUMBERS: number[] = TABLE_AREAS.flatMap((a) => a.tableNumbers);

/**
 * Xác định khu vực phục vụ từ số bàn hoặc định danh bàn (vd: 5, "Bàn 5", "table-5").
 */
export function getTableArea(tableRef: number | string): TableArea {
  const num =
    typeof tableRef === "number"
      ? tableRef
      : parseInt(String(tableRef).replace(/[^0-9]/g, ""), 10);
  const found = TABLE_AREAS.find((area) => area.tableNumbers.includes(num));
  return found ? found.name : "Tầng 1";
}
