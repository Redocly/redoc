/**
 * Fallback for Redoc 2 pages. scripts/add-redoc2-fallback.js adds it to the end of the bundle that
 * publish-cdn.sh uploads as https://cdn.redoc.ly/redoc/latest/bundles/redoc.standalone.js.
 *
 * A Redoc 2 page loads that URL as a classic script and uses the <redoc spec-url> tag or the
 * global Redoc.init() or Redoc.hydrate(). It replaces the global `Redoc`, which holds the
 * Redoc 3 exports, with the two Redoc 2 functions, and sets Redoc 3 CSS variables from the
 * Redoc 2 `theme` option.
 */

// `this` is undefined at the top of a module, so this code runs in a classic script only.
if (this)
  (function () {
    var MIGRATION_GUIDE = 'https://redocly.com/docs/redoc/config-migration';
    var BOTH_MODES = ':root';
    // Redoc 2 had no dark mode, so its colors are applied in light mode only.
    var LIGHT_MODE = ':root:has(.redoc.light)';

    // The Redoc 2 theme options that have a Redoc 3 CSS variable with the same meaning.
    // `colors.text.primary` is left out: dark Redoc 2 themes set it to a light color, and the
    // Redoc 3 page is white.
    var THEME_VARIABLES = {
      'colors.primary.main': [LIGHT_MODE, '--color-primary-base', '--link-color-primary-palette'],
      'typography.fontFamily': [BOTH_MODES, '--font-family-base'],
      'typography.headings.fontFamily': [BOTH_MODES, '--heading-font-family'],
      'typography.code.fontFamily': [BOTH_MODES, '--font-family-monospaced'],
      'sidebar.width': [BOTH_MODES, '--sidebar-width'],
    };

    // The bundle renders a <redoc spec-url> tag itself when it loads.
    var redoc3 = Redoc;

    function applyTheme(theme) {
      if (typeof theme === 'string') {
        try {
          theme = JSON.parse(theme);
        } catch (error) {
          theme = undefined;
        }
      }
      if (!theme || typeof theme !== 'object') return;

      var sheet = document.head.appendChild(document.createElement('style')).sheet;
      var styles = {};
      [BOTH_MODES, LIGHT_MODE].forEach(function (selector) {
        try {
          styles[selector] = sheet.cssRules[sheet.insertRule(selector + '{}')].style;
        } catch (error) {
          // A browser without `:has()` rejects the light mode rule, so the page keeps its colors.
        }
      });

      var ignored = [];
      (function visit(value, path) {
        if (value && typeof value === 'object') {
          Object.keys(value).forEach(function (key) {
            visit(value[key], path ? path + '.' + key : key);
          });
          return;
        }
        var variable = THEME_VARIABLES[path];
        if (!variable) return ignored.push(path);
        var style = styles[variable[0]];
        if (!style) return;
        variable.slice(1).forEach(function (name) {
          style.setProperty(name, String(value));
        });
      })(theme, '');

      if (ignored.length > 0) {
        console.warn(
          'Redoc 3 does not support these Redoc 2 theme options and ignores them: ' +
            ignored.join(', ') +
            '. Use CSS variables instead, see ' +
            MIGRATION_GUIDE,
        );
      }
    }

    console.warn(
      'This page is set up for the old Redoc 2. Please migrate it to Redoc 3: ' + MIGRATION_GUIDE,
    );

    var tag = document.querySelector('redoc');
    if (tag) applyTheme(tag.getAttribute('theme'));

    // Redoc 2 called the callback after the docs rendered, or with the load error.
    function callAfterRender(container, callback) {
      var selector = 'main, :scope > [role="alert"]';
      var pageContent = container.querySelector(selector);
      new MutationObserver(function (_, observer) {
        var rendered = container.querySelector(selector);
        if (!rendered || rendered === pageContent) return;
        observer.disconnect();
        if (rendered.localName === 'main') callback();
        else callback(new Error(rendered.textContent));
      }).observe(container, { childList: true, subtree: true });
    }

    function init(specOrSpecUrl, options, element, callback) {
      applyTheme(options && options.theme);
      Promise.resolve()
        .then(function () {
          redoc3.init(specOrSpecUrl, options || {}, element || undefined);
          if (callback) callAfterRender(element || document.querySelector('redoc'), callback);
        })
        .catch(function (error) {
          console.error(error);
          if (callback) callback(error);
        });
    }

    window.Redoc = {
      init: init,
      // Redoc 3 cannot attach to the markup that Redoc 2 rendered on the server, so it renders the
      // API description of the Redoc 2 state again.
      hydrate: function (state, element, callback) {
        init(state.spec.data || state.spec.url, state.options, element, callback);
      },
    };
  })();
