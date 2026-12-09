// Is signed Cloudinary uploading usable? Evaluated on the server and passed to the form as a boolean,
// so secrets never leave the server and the form can explain itself when uploads aren't configured.
export const uploadsConfigured = (): boolean =>
  Boolean(process.env.CLOUDINARY_API_SECRET && process.env.NEXT_PUBLIC_CLOUDINARY_API_KEY && process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME);
