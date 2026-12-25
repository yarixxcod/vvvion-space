export const READABLE_MAX = 12 * 1024 * 1024;
export const isReadableDocument = (name: string, mime = "") => mime === "application/pdf" || /\.(?:pdf|docx?|xlsx?|pptx?|od[tsp]|rtf)$/i.test(name);
