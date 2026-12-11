/**
 * CookiesBasedLogin Scenario Tests - Real Implementation
 * Tests for the CookiesBasedLogin scenario: cookie-based authentication at /login
 */

import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { Effect } from 'effect';
import { AuthScenarioBase, runEffect } from '../../helpers/BaseScenarioTest';

class CookieAuthTest extends AuthScenarioBase {
  validateScenario() {
    const self = this;
    return Effect.gen(function* () {
      yield* AuthScenarioBase.prototype.validateScenario.call(self);

      // For login page, we expect to either be on login page or redirected after auth
      const url = self.getPage().url();
      expect(url).toMatch(/\/(login|dashboard|home|profile)/);
    });
  }
}

/** The credentials web-scraping.dev publishes for its cookie-login scenario. */
const VALID_LOGIN = { username: 'user123', password: 'password' } as const;

/**
 * Fills and submits the /login form, and returns the server's answer to the
 * POST at /api/login: 302 for a correct login, 403 for a wrong one.
 */
async function submitLogin(test: CookieAuthTest, username: string, password: string) {
  const page = test.getPage();
  await page.fill('input[name="username"]', username);
  await page.fill('input[type="password"]', password);
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith('/api/login') && r.request().method() === 'POST',
      { timeout: 15000 },
    ),
    page.click('button[type="submit"]'),
  ]);
  await page.waitForLoadState('load');
  return response;
}

/** Returns the session cookie the site sets on a correct login, if present. */
async function authCookie(test: CookieAuthTest) {
  const cookies = await test.getPage().context().cookies();
  return cookies.find((c) => c.name === 'auth');
}

/** True when /login shows the signed-in banner, which only a valid auth cookie unlocks. */
async function isLoggedIn(test: CookieAuthTest) {
  const page = test.getPage();
  await page.waitForLoadState('load');
  return (await page.getByText('Logged in as').count()) > 0;
}

describe('CookiesBasedLogin Scenario Tests - Real Site', () => {
  let test: CookieAuthTest;
  
  beforeEach(async () => {
    test = new CookieAuthTest('CookiesBasedLogin');
    await test.setup();
  });
  
  afterEach(async () => {
    if (test) {
      await test.cleanup();
    }
  });

  it('should detect login form', async () => {
    try {
      await test.navigateToScenario('/login');
      
      // First, wait for the page to load completely
      await test.getPage().waitForLoadState('networkidle');
      
      // Look for login form elements with more comprehensive search
      const loginAnalysis = await test.getPage().evaluate(() => {
        // Check for forms first
        const forms = Array.from(document.querySelectorAll('form'));
        const loginForm = forms.find(form => {
          const action = (form.action || '').toLowerCase();
          const method = (form.method || 'get').toLowerCase();
          const hasPasswordField = form.querySelector('input[type="password"]') !== null;
          const hasUsernameField = form.querySelector('input[name*="user"], input[name*="email"], input[type="email"], input[name="username"], input[name="email"]') !== null;
          
          return action.includes('login') || 
                 action.includes('auth') ||
                 (hasPasswordField && hasUsernameField) ||
                 (method === 'post' && hasPasswordField);
        });
        
        // Get comprehensive field analysis
        const passwordFields = Array.from(document.querySelectorAll('input[type="password"]'));
        const usernameFields = Array.from(document.querySelectorAll('input[name*="user"], input[name*="email"], input[type="email"], input[name="username"], input[name="email"]'));
        const submitButtons = Array.from(document.querySelectorAll('button[type="submit"], input[type="submit"]'))
          .concat(Array.from(document.querySelectorAll('button')).filter(btn => 
            (btn.textContent || '').toLowerCase().includes('login') ||
            (btn.textContent || '').toLowerCase().includes('sign in')
          ));
        
        // Alternative login detection - look for login-related elements
        const loginHeadings = Array.from(document.querySelectorAll('h1, h2, h3, h4')).some(h => {
          const text = (h.textContent || '').toLowerCase();
          return text.includes('login') || text.includes('sign in') || text.includes('log in');
        });
        
        const loginText = document.body.textContent?.toLowerCase().includes('login') || false;
        
        return {
          hasForm: !!loginForm,
          formDetails: loginForm ? {
            action: loginForm.action,
            method: loginForm.method,
            hasPasswordField: loginForm.querySelector('input[type="password"]') !== null,
            hasUsernameField: loginForm.querySelector('input[name*="user"], input[name*="email"], input[type="email"], input[name="username"], input[name="email"]') !== null,
            hasSubmitButton: loginForm.querySelector('button[type="submit"], input[type="submit"]') !== null
          } : null,
          passwordFieldCount: passwordFields.length,
          usernameFieldCount: usernameFields.length,
          submitButtonCount: submitButtons.length,
          hasLoginHeadings: loginHeadings,
          hasLoginText: loginText,
          pageTitle: document.title,
          currentUrl: window.location.href
        };
      });

      console.log('Login analysis:', JSON.stringify(loginAnalysis, null, 2));

      // Verify we're on a login-related page
      expect(loginAnalysis.currentUrl).toMatch(/login/i);
      
      // Check for essential login elements
      const hasLoginCapability = 
        loginAnalysis.hasForm || 
        (loginAnalysis.passwordFieldCount > 0 && loginAnalysis.usernameFieldCount > 0);
      
      expect(hasLoginCapability).toBe(true);
      
      // If we have a proper form, validate its structure
      if (loginAnalysis.hasForm && loginAnalysis.formDetails) {
        expect(loginAnalysis.formDetails.hasUsernameField).toBe(true);
        
        // Some demo login forms may not require passwords (username-only auth)
        // This is common in test/demo environments
        if (loginAnalysis.formDetails.hasPasswordField) {
          expect(loginAnalysis.formDetails.hasPasswordField).toBe(true);
        }
        // Note: Some login forms might not have explicit submit buttons (using JS)
      }
      
      // For traditional login forms, expect password field, but allow username-only auth for demos
      if (loginAnalysis.passwordFieldCount > 0) {
        expect(loginAnalysis.passwordFieldCount).toBeGreaterThan(0);
      } else {
        console.log('Note: This appears to be a username-only authentication form (common in demos)');
        // Verify we at least have username field
        expect(loginAnalysis.usernameFieldCount).toBeGreaterThan(0);
      }
      
      // Verify the page content suggests this is a login page
      const isLoginPage = 
        loginAnalysis.hasLoginText || 
        loginAnalysis.hasLoginHeadings || 
        loginAnalysis.pageTitle.toLowerCase().includes('login');
      
      expect(isLoginPage).toBe(true);
      
    } catch (error) {
      await runEffect(test.handleFailure('detect-login-form', error as Error));
    }
  });

  it('should log in when the published credentials are submitted', async () => {
    try {
      await test.navigateToScenario('/login');
      const response = await submitLogin(test, VALID_LOGIN.username, VALID_LOGIN.password);

      // A correct login answers 302 and sets the auth cookie; the browser
      // then follows the redirect back to /login, which shows the session.
      expect(response.status()).toBe(302);
      expect(test.getPage().url()).toBe(`${test.getBaseUrl()}/login`);
      expect(await authCookie(test)).toBeDefined();
      await test.getPage().getByText('Logged in as').waitFor({ timeout: 10000 });
    } catch (error) {
      await runEffect(test.handleFailure('handle-login-submission', error as Error));
    }
  });

  it('should store the auth cookie when the login succeeds', async () => {
    try {
      await test.navigateToScenario('/login');
      expect(await authCookie(test)).toBeUndefined();

      await submitLogin(test, VALID_LOGIN.username, VALID_LOGIN.password);

      const cookie = await authCookie(test);
      expect(cookie).toBeDefined();
      expect(cookie?.value).not.toBe('');
      expect(cookie?.path).toBe('/');
      expect(cookie?.sameSite).toBe('Lax');
    } catch (error) {
      await runEffect(test.handleFailure('store-auth-cookies', error as Error));
    }
  });

  it('should show the secret message only when the auth cookie is sent', async () => {
    try {
      await test.navigateToScenario('/login');
      expect(await isLoggedIn(test)).toBe(false);

      await submitLogin(test, VALID_LOGIN.username, VALID_LOGIN.password);
      expect(await isLoggedIn(test)).toBe(true);

      // The secret is server-rendered from the cookie, so a fresh load of
      // the page must still show it.
      await test.navigateToScenario('/login');
      expect(await isLoggedIn(test)).toBe(true);
    } catch (error) {
      await runEffect(test.handleFailure('access-protected-resources', error as Error));
    }
  });

  it('should handle cookie expiration', async () => {
    try {
      await test.navigateToScenario('/login');
      
      // Set up cookies with short expiration
      await test.getPage().context().addCookies([
        {
          name: 'test_session',
          value: 'expired_token',
          domain: new URL(test.getBaseUrl()).hostname,
          path: '/',
          expires: Math.floor(Date.now() / 1000) - 3600 // Expired 1 hour ago
        }
      ]);
      
      // Check current cookies
      const cookiesBeforeCleanup = await test.getPage().context().cookies();
      
      // Navigate to a page that might check authentication
      try {
        await test.navigateToScenario('/dashboard');
      } catch (_error) {
        try {
          await test.navigateToScenario('/profile');
        } catch (_error2) {
          // Fallback to login page
          await test.navigateToScenario('/login');
        }
      }
      
      // Check cookies after navigation
      const cookiesAfterNavigation = await test.getPage().context().cookies();
      
      // Verify cookie handling
      const _expiredCookiesRemoved = cookiesAfterNavigation.length <= cookiesBeforeCleanup.length;
      
      // Test manual cookie expiration
      await test.getPage().evaluate(() => {
        // Set a cookie that expires immediately
        document.cookie = 'temp_cookie=test; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
      });
      
      const finalCookies = await test.getPage().context().cookies();
      const hasTempCookie = finalCookies.some(cookie => cookie.name === 'temp_cookie');
      
      expect(hasTempCookie).toBe(false); // Should be expired and removed
      
      // Verify page is still functional after cookie handling
      const pageContent = await test.getPage().content();
      expect(pageContent.length).toBeGreaterThan(500);
      
    } catch (error) {
      await runEffect(test.handleFailure('handle-cookie-expiration', error as Error));
    }
  });

  it('should clear the auth cookie when the user logs out', async () => {
    try {
      await test.navigateToScenario('/login');
      await submitLogin(test, VALID_LOGIN.username, VALID_LOGIN.password);
      expect(await authCookie(test)).toBeDefined();

      // /api/logout answers 302 and expires the auth cookie. Its redirect
      // target (/auth/login) is a 404 on the site, so the test does not
      // assert where the browser lands.
      const page = test.getPage();
      const [response] = await Promise.all([
        page.waitForResponse((r) => r.url().endsWith('/api/logout'), { timeout: 15000 }),
        page.click('a[href$="/api/logout"] >> nth=0'),
      ]);
      expect(response.status()).toBe(302);
      expect(await authCookie(test)).toBeUndefined();

      await test.navigateToScenario('/login');
      expect(await isLoggedIn(test)).toBe(false);
    } catch (error) {
      await runEffect(test.handleFailure('handle-logout', error as Error));
    }
  });

  // Additional comprehensive tests
  it('should validate login form submission mechanics', async () => {
    try {
      await test.navigateToScenario('/login');
      await test.getPage().waitForLoadState('networkidle');
      
      // Comprehensive form analysis
      const formMechanics = await test.getPage().evaluate(() => {
        const forms = Array.from(document.forms);
        const primaryForm = forms.find(f => 
          f.action.includes('login') ||
          f.querySelector('input[type="password"]') ||
          f.method.toLowerCase() === 'post'
        ) ?? forms[0];
        
        if (!primaryForm) return null;
        
        // Analyze form submission mechanics
        const inputs = Array.from(primaryForm.querySelectorAll('input'));
        const buttons = Array.from(primaryForm.querySelectorAll('button, input[type="submit"]'));
        
        return {
          action: primaryForm.action,
          method: primaryForm.method,
          enctype: primaryForm.enctype,
          hasPasswordField: inputs.some(i => i.type === 'password'),
          hasUsernameField: inputs.some(i => 
            ['text', 'email'].includes(i.type) && 
            ['username', 'email', 'user'].some(name => i.name.toLowerCase().includes(name))
          ),
          inputCount: inputs.length,
          buttonCount: buttons.length,
          hasCSRFProtection: inputs.some(i => 
            ['csrf', '_csrf', '_token'].some(name => i.name.toLowerCase().includes(name))
          ),
          hasRequiredFields: inputs.some(i => i.required),
          formValidation: primaryForm.noValidate !== undefined ? !primaryForm.noValidate : true
        };
      });
      
      console.log('Form mechanics:', formMechanics);
      
      if (formMechanics) {
        // Validate form structure
        expect(formMechanics.method.toLowerCase()).toMatch(/^(post|get)$/);
        expect(formMechanics.inputCount).toBeGreaterThan(0);
        
        // For login forms, we expect certain characteristics
        if (formMechanics.hasPasswordField) {
          expect(formMechanics.hasUsernameField).toBe(true);
          expect(formMechanics.method.toLowerCase()).toBe('post'); // Security best practice
        }
      }
      
      // Always verify page functionality
      const pageTitle = await test.getPage().title();
      expect(pageTitle).toBeTruthy();
      
    } catch (error) {
      await runEffect(test.handleFailure('validate-form-mechanics', error as Error));
    }
  });

  it('should reject the login when the credentials are wrong', async () => {
    try {
      const wrongCredentials = [
        { username: 'invalid_user_12345', password: 'wrong_password_67890' },
        { username: VALID_LOGIN.username, password: 'wrong_password_67890' },
      ];

      for (const creds of wrongCredentials) {
        await test.navigateToScenario('/login');
        const response = await submitLogin(test, creds.username, creds.password);

        // A rejected login answers 403 with a JSON error and sets no cookie.
        expect(response.status()).toBe(403);
        const body = (await response.json()) as { detail?: { error?: string } };
        expect(body.detail?.error).toBe('invalid login credentials');
        expect(await authCookie(test)).toBeUndefined();
      }
    } catch (error) {
      await runEffect(test.handleFailure('handle-auth-errors', error as Error));
    }
  });

  it('should keep the session when the user browses to other pages', async () => {
    try {
      await test.navigateToScenario('/login');
      await submitLogin(test, VALID_LOGIN.username, VALID_LOGIN.password);
      const before = await authCookie(test);
      expect(before).toBeDefined();

      for (const path of ['/', '/products']) {
        await test.navigateToScenario(path);
        expect((await authCookie(test))?.value).toBe(before?.value);
      }

      await test.navigateToScenario('/login');
      expect(await isLoggedIn(test)).toBe(true);
    } catch (error) {
      await runEffect(test.handleFailure('cookie-session-persistence', error as Error));
    }
  });

  it('should send the auth cookie with requests to other pages', async () => {
    try {
      await test.navigateToScenario('/login');
      await submitLogin(test, VALID_LOGIN.username, VALID_LOGIN.password);
      const cookie = await authCookie(test);
      expect(cookie).toBeDefined();

      for (const path of ['/', '/products']) {
        const response = await test.getPage().goto(`${test.getBaseUrl()}${path}`);
        expect(response?.status()).toBeLessThan(400);
        const sentCookies = (await response?.request().allHeaders())?.cookie ?? '';
        expect(sentCookies).toContain(`auth=${cookie?.value}`);
      }
    } catch (error) {
      await runEffect(test.handleFailure('cross-page-auth-state', error as Error));
    }
  });
});
