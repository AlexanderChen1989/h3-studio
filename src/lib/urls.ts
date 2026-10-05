export const fileUrl = (rel: string | null | undefined): string | null =>
  rel ? `/api/files/${rel.split("/").map(encodeURIComponent).join("/")}` : null;
export const downloadUrl = (rel: string, name: string): string => `${fileUrl(rel)}?dl=1&name=${encodeURIComponent(name)}`;
