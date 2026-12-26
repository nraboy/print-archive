import { useEffect } from "react";

export const hasFiles = (event: { dataTransfer: DataTransfer | null }) =>
  event.dataTransfer?.types.includes("Files") ?? false;

/**
 * A file dropped beside a dropzone would replace the page, losing the form.
 * `FilePicker` calls this; so does a form that takes its picker away for a
 * while.
 */
export function useBlockStrayDrops() {
  useEffect(() => {
    const block = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    return () => {
      window.removeEventListener("dragover", block);
      window.removeEventListener("drop", block);
    };
  }, []);
}
