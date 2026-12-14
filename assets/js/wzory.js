'use strict';
// Enlarge the exact same public sample. Issued credentials are rendered separately in the portal.
(() => {
  const dialog = document.getElementById('sk-instructor-dialog');
  const link = dialog.querySelector('.sk-sample-link');
  const zoom = dialog.querySelector('.sk-sample-zoom');
  for (const button of document.querySelectorAll('#legitymacje .sk-instructor-trigger')) {
    button.addEventListener('click', () => {
      const sample = button.querySelector('.sk-id-sample');
      zoom.replaceChildren(sample.cloneNode(true));
      link.hash = sample.lang;
      dialog.showModal();
      dialog.scrollTop = 0;
    });
  }
})();
