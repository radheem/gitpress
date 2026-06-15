/*
 * forms.js — client for the lead + feedback forms.
 *
 * Posts to the Apps Script web app with Content-Type:text/plain so the browser
 * sends a "simple" request and skips the CORS preflight (Apps Script can't answer
 * an OPTIONS preflight). The server parses the text body as JSON. We then read the
 * {ok} JSON response to drive the success / error UX — no page navigation.
 *
 * A page may contain the lead form, the feedback form, or both; wireForm() no-ops
 * when its target form isn't present.
 */
(function () {
  var ENDPOINT = (window.CONFIG && window.CONFIG.SCRIPT_URL) || '';

  function show(el, msg) {
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function wireForm(formId, formType, collect, validate) {
    var form = document.getElementById(formId);
    if (!form) return; // page doesn't include this form

    var errEl = form.querySelector('[data-error]');
    var btn = form.querySelector('[type="submit"]');
    var thanks = document.getElementById(formId + 'Thanks');
    var busy = false;

    form.addEventListener('submit', function (e) {
      e.preventDefault(); // never navigate
      if (busy) return;
      if (errEl) errEl.classList.add('hidden');

      var problem = validate ? validate(form) : null;
      if (problem) { show(errEl, problem); return; }

      var payload = collect(form);
      payload.formType = formType;
      payload.website = form.website ? form.website.value : ''; // honeypot
      payload.userAgent = navigator.userAgent;
      payload.pageUrl = location.href;
      if (formType === 'lead' && !payload.source) payload.source = document.title;

      busy = true;
      var label = btn ? btn.textContent : '';
      if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }

      fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        redirect: 'follow',
      })
        .then(function (res) {
          return res.json().catch(function () { return { ok: true }; }); // tolerate 302→opaque
        })
        .then(function (data) {
          if (data && data.ok === false) throw new Error(data.error || 'server');
          form.classList.add('hidden');
          if (thanks) {
            thanks.classList.remove('hidden');
            thanks.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        })
        .catch(function () {
          show(errEl, 'Sorry — something went wrong. Please try again.');
        })
        .finally(function () {
          busy = false;
          if (btn) { btn.disabled = false; btn.textContent = label; }
        });
    });
  }

  function val(form, name) {
    var el = form.elements[name];
    return el ? String(el.value || '').trim() : '';
  }
  function isEmail(s) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s); }

  // --- Lead form ---
  wireForm(
    'leadForm',
    'lead',
    function (form) {
      return {
        name: val(form, 'name'),
        email: val(form, 'email'),
        company: val(form, 'company'),
        message: val(form, 'message'),
        source: val(form, 'source'),
      };
    },
    function (form) {
      if (!val(form, 'name')) return 'Please enter your name.';
      if (!isEmail(val(form, 'email'))) return 'Please enter a valid email address.';
      if (!val(form, 'message')) return 'Please enter a message.';
      return null;
    }
  );

  // --- Feedback form ---
  wireForm(
    'feedbackForm',
    'feedback',
    function (form) {
      var rating = form.elements['rating'];
      return {
        rating: rating ? rating.value : '',
        category: val(form, 'category'),
        comments: val(form, 'comments'),
        email: val(form, 'email'),
      };
    },
    function (form) {
      var rating = form.elements['rating'];
      if (!rating || !rating.value) return 'Please pick a rating.';
      var email = val(form, 'email');
      if (email && !isEmail(email)) return 'That email address looks invalid.';
      return null;
    }
  );
})();
