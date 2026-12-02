// Ask before Undo / End night go through. Classic script with no imports, so it
// still works if table.js fails to load (and the CSP blocks inline handlers).
for (const form of document.querySelectorAll('form[data-confirm]')) {
  form.addEventListener('submit', (e) => {
    if (!confirm(form.dataset.confirm)) e.preventDefault();
  });
}
