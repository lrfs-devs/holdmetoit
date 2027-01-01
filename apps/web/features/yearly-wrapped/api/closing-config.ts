import "server-only";

export function closingConfig() {
   return {
      recipient: process.env.WRAPPED_PRIVATE_RECIPIENT_ID,
      raw: process.env.WRAPPED_PRIVATE_MESSAGE,
   };
}
