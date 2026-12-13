// Applies the saved theme before first paint, to avoid a flash. Loaded by
// index.html as a plain script: the Content Security Policy allows no inline
// ones. The storage key is THEME_STORAGE_KEY (components/theme-context.ts).
(function () {
  var theme = localStorage.getItem("print-archive-theme") || "system";
  var dark =
    theme === "dark" ||
    (theme === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.add(dark ? "dark" : "light");
})();
