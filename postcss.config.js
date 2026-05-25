/**
 * PostCSS configuration consumed by Next.js's built-in CSS pipeline.
 * Tailwind generates utility classes; autoprefixer adds vendor prefixes.
 */
module.exports = {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};
