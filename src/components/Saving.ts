/** Hands the browser a file that is made here. */
export const saveFile = (file: File) => {
  const href = URL.createObjectURL(file);
  const link = Object.assign(document.createElement("a"), { href, download: file.name });
  link.click();
  URL.revokeObjectURL(href);
};
