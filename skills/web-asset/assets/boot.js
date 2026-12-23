const show = (text) => {
  const info = document.getElementById("info");
  if (info) info.textContent = `Load failed: ${text}`;
};

window.addEventListener(
  "error",
  (event) => show(event.message || "a script did not load"),
  true,
);
window.addEventListener("unhandledrejection", (event) =>
  show(event.reason?.message ?? event.reason),
);
