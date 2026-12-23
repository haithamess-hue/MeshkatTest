/* Meshkat landing page — fills text from content/*.json, handles language and the form.
   You should not need to edit this file to change any wording: edit content/en.json, content/ar.json
   and content/settings.json instead. */
(function () {
  'use strict';

  var LANGS = ['en', 'ar'];
  var STORAGE_KEY = 'meshkat-lang';
  var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];

  var state = { lang: 'en', content: {}, settings: {}, cache: {} };
  var root = document.documentElement;

  /* ---------- helpers ---------- */
  function get(obj, path) {
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }
  function t(key) {
    var v = get(state.content, key);
    return typeof v === 'string' ? v : '';
  }
  function store(key, value) {
    try {
      if (value === undefined) return window.localStorage.getItem(key);
      window.localStorage.setItem(key, value);
    } catch (e) { return null; }
  }
  function isSet(value) {
    return typeof value === 'string' && value.trim() !== '' && value.indexOf('PASTE_') !== 0;
  }
  function loadJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.json();
    });
  }
  function loadLang(lang) {
    if (state.cache[lang]) return Promise.resolve(state.cache[lang]);
    return loadJSON('content/' + lang + '.json').then(function (data) {
      state.cache[lang] = data;
      return data;
    });
  }

  /* ---------- language ---------- */
  function pickLanguage() {
    var fromUrl = new URLSearchParams(location.search).get('lang');
    if (LANGS.indexOf(fromUrl) !== -1) return fromUrl;
    var saved = store(STORAGE_KEY);
    if (LANGS.indexOf(saved) !== -1) return saved;
    var browser = (navigator.language || '').toLowerCase();
    return browser.indexOf('ar') === 0 ? 'ar' : 'en';
  }

  function setLanguage(lang) {
    return loadLang(lang).then(function (content) {
      state.lang = lang;
      state.content = content;
      store(STORAGE_KEY, lang);
      // keep a shared ?lang= link in sync with the visitor's choice
      var url = new URL(location.href);
      if (url.searchParams.has('lang')) {
        url.searchParams.set('lang', lang);
        history.replaceState(null, '', url);
      }
      render();
    });
  }

  /* ---------- fill the page ---------- */
  function render() {
    root.lang = state.lang;
    root.dir = state.lang === 'ar' ? 'rtl' : 'ltr';

    // Each page names its own title/description block with <html data-meta="..."> (default: meta)
    var metaKey = root.getAttribute('data-meta') || 'meta';
    document.title = t(metaKey + '.title');
    var desc = document.querySelector('meta[name="description"]');
    if (desc) desc.setAttribute('content', t(metaKey + '.description'));

    var year = String(new Date().getFullYear());
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      if (el.hasAttribute('data-busy')) return; // a button showing "Sending…"
      el.textContent = t(el.getAttribute('data-i18n')).replace('{year}', year);
    });
    document.querySelectorAll('[data-i18n-attr]').forEach(function (el) {
      el.getAttribute('data-i18n-attr').split(';').forEach(function (pair) {
        var parts = pair.split(':');
        if (parts.length === 2) el.setAttribute(parts[0].trim(), t(parts[1].trim()));
      });
    });

    // dropdowns: values stay in English (for the sheet), labels follow the language
    document.querySelectorAll('select[data-options]').forEach(function (sel) {
      var current = sel.value;
      var options = get(state.content, sel.getAttribute('data-options')) || [];
      sel.innerHTML = '';
      var first = new Option(t('forms.choose'), '');
      first.disabled = true;
      sel.add(first);
      options.forEach(function (o) { sel.add(new Option(o.label, o.value)); });
      sel.value = current;
      if (sel.value !== current || !current) sel.value = '';
      syncOther(sel);
    });

    // checkbox groups
    document.querySelectorAll('[data-checks]').forEach(function (group) {
      var box = group.querySelector('.checks');
      var name = group.getAttribute('data-required-group');
      var checked = Array.prototype.map.call(box.querySelectorAll('input:checked'), function (i) { return i.value; });
      var options = get(state.content, group.getAttribute('data-checks')) || [];
      box.innerHTML = '';
      options.forEach(function (o, i) {
        var id = group.id + '-' + i;
        var label = document.createElement('label');
        label.className = 'check';
        label.setAttribute('for', id);
        var input = document.createElement('input');
        input.type = 'checkbox';
        input.id = id;
        input.name = name;
        input.value = o.value;
        input.checked = checked.indexOf(o.value) !== -1;
        var span = document.createElement('span');
        span.textContent = o.label;
        label.appendChild(input);
        label.appendChild(span);
        box.appendChild(label);
      });
    });

    renderLists();

    // error messages already on screen switch language too
    document.querySelectorAll('.field-error[data-key]').forEach(function (el) {
      el.textContent = t(el.getAttribute('data-key'));
    });
    document.querySelectorAll('.form-status[data-key]').forEach(function (el) {
      el.textContent = t(el.getAttribute('data-key'));
    });
  }

  /* ---------- "Other" answers ----------
     A <select data-other="id-of-a-field"> shows that field only while "Other" is chosen,
     and makes it required then. Hidden, it is not checked or sent. */
  function syncOther(sel) {
    var id = sel.getAttribute('data-other');
    var field = id && document.getElementById(id);
    if (!field) return;
    var show = sel.value === 'Other';
    var input = field.querySelector('input, textarea');
    field.hidden = !show;
    input.disabled = !show;
    input.required = show;
    if (!show) showError(field, '');
  }
  function setupOther() {
    document.querySelectorAll('select[data-other]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        syncOther(sel);
        if (sel.value === 'Other') document.getElementById(sel.getAttribute('data-other')).querySelector('input, textarea').focus();
      });
      syncOther(sel);
    });
  }

  /* ---------- lists whose length can change: client logos, testimonials, FAQ ---------- */
  function make(tag, text, className) {
    var el = document.createElement(tag);
    if (text) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function fill(id, items, build) {
    var box = document.getElementById(id);
    if (!box) return;
    box.textContent = '';
    (items || []).forEach(function (item) { box.appendChild(build(item)); });
  }
  function renderLists() {
    var logos = state.settings.partnerLogos || [];
    var logoBox = document.getElementById('logos');
    if (logoBox) logoBox.hidden = !logos.length;
    fill('logo-list', logos, function (logo) {
      var li = make('li'), img = make('img');
      img.src = logo.image;
      img.alt = logo.name;
      li.appendChild(img);
      return li;
    });

    fill('quotes', get(state.content, 'proof.items'), function (item) {
      var li = make('li'), who = make('p', '', 'quote-who');
      who.appendChild(make('strong', item.name));
      who.appendChild(make('span', item.role));
      li.appendChild(make('blockquote', item.quote));
      li.appendChild(who);
      return li;
    });

    // keep open answers open when the language changes
    var open = Array.prototype.map.call(document.querySelectorAll('#faq-list details'), function (d) { return d.open; });
    var n = 0;
    fill('faq-list', get(state.content, 'faq.items'), function (item) {
      var d = make('details');
      d.open = open.length ? !!open[n] : n === 0;
      n += 1;
      d.appendChild(make('summary', item.q));
      d.appendChild(make('p', item.a));
      return d;
    });
  }

  function setupMenuAndQuotes() {
    var menu = document.getElementById('menu');
    if (menu) {
      document.addEventListener('click', function (e) {
        if (!menu.contains(e.target) || e.target.closest('#menu a')) menu.open = false;
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); }
      });
    }
    var quotes = document.getElementById('quotes');
    if (quotes) {
      document.getElementById('quote-nav').addEventListener('click', function (e) {
        var b = e.target.closest('[data-move]');
        if (!b || !quotes.firstElementChild) return;
        var step = quotes.firstElementChild.offsetWidth + 16;
        quotes.scrollBy({ left: step * Number(b.getAttribute('data-move')) * (root.dir === 'rtl' ? -1 : 1), behavior: 'smooth' });
      });
    }
  }

  function applySettings() {
    var s = state.settings;

    document.querySelectorAll('[data-link="calendar"]').forEach(function (a) {
      if (isSet(s.calendarUrl)) {
        a.href = s.calendarUrl;
        a.target = '_blank';
        a.rel = 'noopener';
      } else {
        // No calendar link yet: send people to the company form instead of a dead link
        a.setAttribute('data-goto', 'company');
      }
    });

    document.querySelectorAll('[data-link="email"]').forEach(function (a) {
      if (isSet(s.contactEmail)) a.href = 'mailto:' + s.contactEmail;
      else a.hidden = true;
    });
    document.querySelectorAll('[data-link="linkedin"]').forEach(function (a) {
      if (isSet(s.linkedinUrl)) a.href = s.linkedinUrl;
      else a.hidden = true;
    });

    document.querySelectorAll('[data-link="privacy"]').forEach(function (a) {
      if (isSet(s.privacyUrl)) a.href = s.privacyUrl;
      else a.closest('[data-group]').hidden = true;
    });

    document.querySelectorAll('#proof, [data-needs-proof]').forEach(function (el) {
      el.hidden = s.showProof !== true;
    });
    renderLists(); // logos come from the settings
  }

  /* ---------- "I'm hiring" / "I'm looking for a job" tabs ----------
     All tabs on the page move together. Parts marked data-for="company" or data-for="candidate"
     show only on their side. Add ?for=candidate to a link to open the page on the candidate side. */
  function selectTab(side) {
    if (!document.querySelector('[data-tab="' + side + '"]')) return;
    document.querySelectorAll('[data-tab]').forEach(function (tab) {
      var on = tab.getAttribute('data-tab') === side;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
    });
    document.querySelectorAll('[data-for]').forEach(function (el) {
      el.hidden = el.getAttribute('data-for') !== side;
    });
  }
  function setupTabs() {
    document.querySelectorAll('[data-tab]').forEach(function (tab) {
      // keep the clicked tabs in place while the parts around them change height
      function choose(target) {
        var before = target.getBoundingClientRect().top;
        selectTab(target.getAttribute('data-tab'));
        window.scrollBy({ top: target.getBoundingClientRect().top - before, behavior: 'instant' });
      }
      tab.addEventListener('click', function () { choose(tab); });
      tab.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        var other = tab.nextElementSibling || tab.previousElementSibling;
        choose(other);
        other.focus({ preventScroll: true });
      });
    });
    var side = new URLSearchParams(location.search).get('for');
    if (side === 'candidate' || side === 'company') selectTab(side);
  }

  /* ---------- "Hire talent" buttons ---------- */
  function setupGoto() {
    // Every [data-goto] button scrolls to this page's form
    document.addEventListener('click', function (e) {
      var link = e.target.closest('[data-goto]');
      if (!link) return;
      e.preventDefault();
      var forms = document.getElementById('forms');
      if (!forms) return;
      selectTab(link.getAttribute('data-goto'));
      // a pricing button also fills in the tier the visitor chose
      var tier = link.getAttribute('data-tier');
      if (tier) document.getElementById('c-vetting').value = tier;
      var panel = forms.querySelector('.panel:not([hidden])');
      forms.scrollIntoView();
      if (panel) panel.focus({ preventScroll: true });
    });
  }

  /* ---------- form validation ---------- */
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function normalizeUrl(value) {
    var v = value.trim();
    if (!v) return v;
    if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
    return v;
  }
  function isValidUrl(value) {
    try {
      var u = new URL(normalizeUrl(value));
      return /^https?:$/.test(u.protocol) && /\.[a-z]{2,}$/i.test(u.hostname);
    } catch (e) { return false; }
  }

  function fieldOf(el) { return el.closest('.field'); }

  function showError(field, key) {
    var err = field.querySelector('.field-error');
    var controls = field.querySelectorAll('input, select, textarea');
    if (key) {
      field.classList.add('has-error');
      err.setAttribute('data-key', key);
      err.textContent = t(key);
    } else {
      field.classList.remove('has-error');
      err.removeAttribute('data-key');
      err.textContent = '';
    }
    controls.forEach(function (c) {
      if (key) {
        c.setAttribute('aria-invalid', 'true');
        c.setAttribute('aria-describedby', err.id);
      } else {
        c.removeAttribute('aria-invalid');
      }
    });
  }

  function checkControl(el) {
    var value = (el.value || '').trim();
    if (el.required && !value) return el.tagName === 'SELECT' ? 'errors.select' : 'errors.required';
    if (value && el.getAttribute('data-validate') === 'email' && !EMAIL_RE.test(value)) return 'errors.email';
    if (value && el.getAttribute('data-validate') === 'url' && !isValidUrl(value)) return 'errors.url';
    return '';
  }

  function checkGroup(group) {
    return group.querySelector('input:checked') ? '' : 'errors.checkbox';
  }

  function validateForm(form) {
    var firstBad = null;
    form.querySelectorAll('input:not([type="checkbox"]):not([name="website_url"]):not(:disabled), select, textarea:not(:disabled)').forEach(function (el) {
      var key = checkControl(el);
      if (fieldOf(el).querySelector('.field-error')) showError(fieldOf(el), key);
      if (key && !firstBad) firstBad = el;
    });
    form.querySelectorAll('[data-required-group]').forEach(function (group) {
      var key = checkGroup(group);
      showError(group, key);
      if (key && !firstBad) firstBad = group.querySelector('input');
    });
    return firstBad;
  }

  function liveRecheck(form) {
    // once a field shows an error, clear it as soon as the visitor fixes it
    form.addEventListener('input', recheck);
    form.addEventListener('change', recheck);
    function recheck(e) {
      var el = e.target;
      var group = el.closest('[data-required-group]');
      if (group) {
        if (group.classList.contains('has-error')) showError(group, checkGroup(group));
        return;
      }
      var field = fieldOf(el);
      if (field && field.classList.contains('has-error')) showError(field, checkControl(el));
    }
    form.addEventListener('focusout', function (e) {
      var el = e.target;
      if (el.type === 'checkbox' || !el.value || !fieldOf(el) || !fieldOf(el).querySelector('.field-error')) return;
      showError(fieldOf(el), checkControl(el));
    });
  }

  /* ---------- form sending ---------- */
  function setStatus(form, key) {
    var el = form.querySelector('.form-status');
    if (key) { el.setAttribute('data-key', key); el.textContent = t(key); }
    else { el.removeAttribute('data-key'); el.textContent = ''; }
  }

  function showSuccess(form) {
    var success = form.parentNode.querySelector('.success');
    form.hidden = true;
    success.hidden = false;
    success.focus();
  }

  function buildBody(form) {
    var body = new URLSearchParams();
    var multi = {};
    new FormData(form).forEach(function (value, name) {
      var v = String(value).trim();
      var el = form.querySelector('[name="' + name + '"]');
      if (el && el.getAttribute('data-validate') === 'url') v = normalizeUrl(v);
      if (el && el.type === 'checkbox') { (multi[name] = multi[name] || []).push(v); return; }
      body.append(name, v);
    });
    Object.keys(multi).forEach(function (k) { body.append(k, multi[k].join(', ')); });

    var params = new URLSearchParams(location.search);
    body.append('formType', form.getAttribute('data-form-type'));
    body.append('lang', state.lang);
    body.append('pageUrl', location.href);
    body.append('submittedAt', new Date().toISOString());
    UTM_KEYS.forEach(function (k) { body.append(k, params.get(k) || ''); });
    return body;
  }

  function setupForm(form) {
    liveRecheck(form);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      setStatus(form, '');

      var firstBad = validateForm(form);
      if (firstBad) {
        setStatus(form, 'forms.fixErrors');
        firstBad.focus();
        return;
      }

      // Honeypot: real people never see this field. If it's filled, pretend it worked.
      if (form.querySelector('[name="website_url"]').value) { showSuccess(form); return; }

      if (!isSet(state.settings.formEndpoint)) {
        setStatus(form, 'forms.errorNotConfigured');
        return;
      }

      var button = form.querySelector('[type="submit"]');
      button.disabled = true;
      button.setAttribute('data-busy', '');
      button.textContent = t('forms.sending');

      var endpoint = state.settings.formEndpoint;
      // Formspree answers with JSON when asked, so we can confirm the answer was saved.
      // Google Apps Script can't, so it is sent "fire and forget" instead.
      var request = /formspree\.io/.test(endpoint)
        ? fetch(endpoint, { method: 'POST', headers: { Accept: 'application/json' }, body: buildBody(form) })
            .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); })
        : fetch(endpoint, { method: 'POST', mode: 'no-cors', body: buildBody(form) });

      request
        .then(function () { showSuccess(form); })
        .catch(function () { setStatus(form, 'forms.errorNetwork'); })
        .then(function () {
          button.disabled = false;
          button.removeAttribute('data-busy');
          button.textContent = t(button.getAttribute('data-label'));
        });
    });
  }

  /* ---------- start ---------- */
  function start() {
    setupTabs();
    setupGoto();
    setupOther();
    setupMenuAndQuotes();
    document.querySelectorAll('form[data-form-type]').forEach(setupForm);
    document.getElementById('lang-switch').addEventListener('click', function () {
      setLanguage(state.lang === 'en' ? 'ar' : 'en').catch(function (err) {
        console.error('Meshkat: could not switch language.', err);
      });
    });

    Promise.all([loadJSON('content/settings.json'), setLanguage(pickLanguage())])
      .then(function (results) {
        state.settings = results[0] || {};
        applySettings();
      })
      .catch(function (err) {
        console.error('Meshkat: could not load page content.', err);
        document.getElementById('load-error').hidden = false;
      })
      .then(function () { root.classList.remove('is-loading'); });
  }

  start();
})();
