// Home Assistant supplies the sidebar colour for the active theme.
(() => {
  const icons = window.customIcons ??= {};
  const ring = (x, y) =>
    `M${x - 3.25} ${y}a3.25 3.25 0 1 1 6.5 0a3.25 3.25 0 1 1-6.5 0Z` +
    `M${x - 1.5} ${y}a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0Z`;
  const path = [
    ring(4.75, 6), ring(19.25, 6), ring(4.75, 18), ring(19.25, 18),
    "M3.75 8H5.75V16H3.75Z M18.25 8H20.25V16H18.25Z",
    "M7.09 6.63L18.19 15.83L16.91 17.37L5.81 8.17Z"
  ].join(" ");
  icons["nexus-flow"] = {
    async getIcon(name) {
      if (name === "nodes") return { viewBox: "0 0 24 24", path };
    }
  };
})();
