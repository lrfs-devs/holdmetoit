/**
 * Copies plain text to the user's clipboard using the Clipboard API when
 * available, with a fallback to a temporary textarea and `execCommand("copy")`
 * for non-secure contexts.
 */
export async function copyTextToClipboard(text: string): Promise<void> {
   if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
   }

   const textArea = document.createElement("textarea");
   textArea.value = text;
   textArea.style.position = "fixed";
   textArea.style.opacity = "0";
   document.body.appendChild(textArea);
   try {
      textArea.select();
      const success = document.execCommand("copy");
      if (!success) {
         throw new Error("execCommand copy failed");
      }
   } finally {
      document.body.removeChild(textArea);
   }
}
