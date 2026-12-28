// Analytics consent gate for metalgym88.
//
// Google Tag Manager is loaded only after an explicit, stored authorization.
// The banner never blocks the product: declining simply keeps analytics off.

(() => {
  const GTM_ID = 'GTM-WHR5BKW7';
  const STORAGE_KEY = 'metalgym88_analytics_consent';
  const GRANTED = 'granted';
  const DENIED = 'denied';
  const GTM_SRC = `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`;

  let banner = null;
  let decision = readDecision();
  let gtmWasLoaded = false;

  function readDecision() {
    try {
      const value = window.localStorage.getItem(STORAGE_KEY);
      return value === GRANTED || value === DENIED ? value : null;
    } catch (error) {
      // Private browsing can make storage unavailable. The product keeps working
      // and the choice will be requested again on the next visit.
      return null;
    }
  }

  function writeDecision(value) {
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
    } catch (error) {
      // The choice remains active for this visit even when it cannot be saved.
    }
  }

  function clearDecision() {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch (error) {
      // There is no persisted choice to remove when storage is unavailable.
    }
  }

  function prepareDataLayer() {
    window.dataLayer = window.dataLayer || [];
    if (typeof window.gtag !== 'function') {
      window.gtag = function () {
        window.dataLayer.push(arguments);
      };
      window.gtag('js', new Date());
    }
  }

  function loadGtm() {
    prepareDataLayer();

    const existing = document.querySelector(`script[src="${GTM_SRC}"]`);
    if (existing) {
      gtmWasLoaded = true;
      return;
    }

    const script = document.createElement('script');
    script.async = true;
    script.src = GTM_SRC;
    script.dataset.analyticsConsent = GRANTED;
    document.head.appendChild(script);
    gtmWasLoaded = true;
  }

  function syncBodySpace() {
    if (!banner || !document.body) return;

    const height = Math.ceil(banner.getBoundingClientRect().height);
    document.body.style.setProperty('--analytics-consent-space', `${height + 24}px`);
  }

  function showBanner(moveFocus = false) {
    if (!banner) {
      banner = createBanner();
      document.body.appendChild(banner);
    }

    banner.hidden = false;
    document.body.classList.add('analytics-consent-open');
    syncBodySpace();

    if (moveFocus) {
      window.requestAnimationFrame(() => {
        banner.querySelector('[data-analytics-consent="granted"]')?.focus();
      });
    }
  }

  function hideBanner() {
    if (!banner) return;

    banner.hidden = true;
    document.body.classList.remove('analytics-consent-open');
    document.body.style.removeProperty('--analytics-consent-space');
  }

  function decide(value) {
    decision = value;
    writeDecision(value);
    hideBanner();

    if (value === GRANTED) {
      loadGtm();
      return;
    }

    // If GTM was already active, a clean reload ensures that it stops sending
    // signals after the person chooses to continue without analytics.
    if (gtmWasLoaded) {
      window.location.reload();
    }
  }

  function createBanner() {
    const aside = document.createElement('aside');
    aside.id = 'analytics-consent-banner';
    aside.className = 'analytics-consent-banner';
    aside.setAttribute('role', 'region');
    aside.setAttribute('aria-label', 'Preferencias de analítica del sitio');
    aside.setAttribute('aria-labelledby', 'analytics-consent-title');
    aside.setAttribute('aria-describedby', 'analytics-consent-description');

    const content = document.createElement('div');
    content.className = 'analytics-consent-banner__content';

    const copy = document.createElement('div');
    const title = document.createElement('h2');
    title.id = 'analytics-consent-title';
    title.className = 'analytics-consent-banner__title';
    title.textContent = 'Ayúdanos a mejorar el sitio';

    const description = document.createElement('p');
    description.id = 'analytics-consent-description';
    description.className = 'analytics-consent-banner__description';
    description.textContent = 'Podemos usar Google Analytics para entender cómo se usa el sitio y mejorarlo. Solo se activa si lo autorizas, no identifica tu cuenta ni tu registro de entrenamiento, y puedes seguir usando metalgym88 sin concedernos ese permiso.';

    const privacyLink = document.createElement('a');
    privacyLink.className = 'analytics-consent-banner__link';
    privacyLink.textContent = 'Ver la política de privacidad';
    const privacyPath = document.body?.dataset.privacyUrl || 'legal/privacidad.html';
    privacyLink.href = new URL(privacyPath, document.baseURI).href;

    copy.append(title, description, privacyLink);

    const actions = document.createElement('div');
    actions.className = 'analytics-consent-banner__actions';

    const grantButton = document.createElement('button');
    grantButton.type = 'button';
    grantButton.className = 'analytics-consent-banner__button analytics-consent-banner__button--primary';
    grantButton.dataset.analyticsConsent = GRANTED;
    grantButton.textContent = 'Autorizar analítica';

    const denyButton = document.createElement('button');
    denyButton.type = 'button';
    denyButton.className = 'analytics-consent-banner__button analytics-consent-banner__button--secondary';
    denyButton.dataset.analyticsConsent = DENIED;
    denyButton.textContent = 'Continuar sin analítica';

    grantButton.addEventListener('click', () => decide(GRANTED));
    denyButton.addEventListener('click', () => decide(DENIED));

    actions.append(grantButton, denyButton);
    content.append(copy, actions);
    aside.appendChild(content);

    return aside;
  }

  function wirePreferencesButton() {
    const button = document.getElementById('btn-analytics-preferences');
    if (!button || button.dataset.analyticsPreferencesWired === 'true') return;

    button.dataset.analyticsPreferencesWired = 'true';
    button.addEventListener('click', () => {
      const panel = button.closest('[data-legal-panel]');
      const closeButton = panel?.querySelector('[data-legal-close]');
      closeButton?.click();
      window.__metalgym88Consent.reset();
    });
  }

  function init() {
    if (!document.body) return;

    wirePreferencesButton();

    // First-visit modal removed: analytics stays off unless a previous
    // decision already authorized it. Preferences can still be changed
    // from the privacy page's "Cambiar preferencias de analítica" button.
    if (decision === GRANTED) {
      loadGtm();
    }
  }

  // Small public API for the privacy page to request the choice again.
  window.__metalgym88Consent = Object.freeze({
    reset() {
      clearDecision();
      decision = null;
      showBanner(true);
    },
  });

  window.addEventListener('resize', syncBodySpace);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
