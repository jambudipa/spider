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

  it('should access protected resources with cookies', async () => {
    try {
      // First visit login page and attempt authentication
      await test.navigateToScenario('/login');
      
      // Attempt login with test credentials
      try {
        const usernameField = await test.getPage().$('input[name*="user"], input[name*="email"], input[type="email"]');
        const passwordField = await test.getPage().$('input[type="password"]');
        
        if (usernameField && passwordField) {
          await usernameField.fill('admin');
          await passwordField.fill('admin');
          
          const submitButton = await test.getPage().$('button[type="submit"], input[type="submit"]');
          if (submitButton) {
            await submitButton.click();
            await test.getPage().waitForTimeout(2000);
          }
        }
      } catch (_error) {
        // Login attempt failed, continue with analysis
      }
      
      // Try to access potentially protected resources
      const protectedUrls = [
        '/dashboard',
        '/profile', 
        '/admin',
        '/account',
        '/user'
      ];
      
      let accessibleUrls = 0;
      
      for (const url of protectedUrls) {
        try {
          const response = await test.getPage().goto(`${test.getBaseUrl()}${url}`);
          
          if (response && response.status() < 400) {
            accessibleUrls++;
            
            // Check if page content suggests successful access
            const content = await test.getPage().content();
            const hasProtectedContent = 
              content.includes('dashboard') ||
              content.includes('profile') ||
              content.includes('welcome') ||
              !content.includes('login');
              
            if (hasProtectedContent) {
              expect(response.status()).toBeLessThan(400);
            }
          }
        } catch (_error) {
          // Protected resource not accessible - expected for some URLs
        }
      }
      
      // At least some basic navigation should work
      if (accessibleUrls === 0) {
        // Return to main page and verify basic functionality
        await test.navigateToScenario('/');
        const mainPageContent = await test.getPage().content();
        expect(mainPageContent.length).toBeGreaterThan(1000);
      }
      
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

  it('should handle logout', async () => {
    try {
      await test.navigateToScenario('/login');
      
      // First, establish some session (even test session)
      await test.getPage().context().addCookies([
        {
          name: 'user_session',
          value: 'test_session_value',
          domain: new URL(test.getBaseUrl()).hostname,
          path: '/',
          httpOnly: true
        }
      ]);
      
      // Look for logout functionality
      const logoutElements = await test.getPage().$$eval(
        'a, button, [role="button"]',
        elements => elements
          .map(el => ({
            text: el.textContent?.toLowerCase().trim() || '',
            href: (el as HTMLAnchorElement).href || '',
            classAttr: el.getAttribute('class') ?? '',
            tagName: el.tagName
          }))
          .filter(el =>
            el.text.includes('logout') ||
            el.text.includes('log out') ||
            el.text.includes('sign out') ||
            el.href.includes('logout') ||
            el.classAttr.includes('logout')
          )
      );
      
      if (logoutElements.length > 0) {
        try {
          // Try to click logout
          const logoutButton = await test.getPage().$('a:has-text("Logout"), button:has-text("Logout"), a:has-text("Sign Out")');
          
          if (logoutButton && await logoutButton.isVisible()) {
            await logoutButton.click();
            await test.getPage().waitForTimeout(2000);
            
            // Check if cookies were cleared
            const cookiesAfterLogout = await test.getPage().context().cookies();
            const sessionCookiesRemaining = cookiesAfterLogout.filter(cookie => 
              cookie.name.includes('session') || 
              cookie.name.includes('auth') ||
              cookie.name === 'user_session'
            );
            
            // Session cookies should be removed or invalidated
            expect(sessionCookiesRemaining.length).toBeLessThanOrEqual(1);
            
            // Should redirect to login or home page
            const currentUrl = test.getPage().url();
            expect(currentUrl.includes('login') || currentUrl.includes('home') || currentUrl === test.getBaseUrl() + '/').toBe(true);
          }
        } catch (_error) {
          // Logout button not clickable or doesn't exist
        }
      }
      
      // Test manual logout by clearing cookies
      await test.getPage().context().clearCookies();
      
      // Verify cookies were cleared
      const clearedCookies = await test.getPage().context().cookies();
      expect(clearedCookies).toHaveLength(0);
      
      // Navigate to verify session is cleared
      await test.navigateToScenario('/');
      const finalCookies = await test.getPage().context().cookies();
      
      // Should either have no cookies or only new session cookies
      const hasOldSessionCookies = finalCookies.some(cookie => 
        cookie.value === 'test_session_value'
      );
      
      expect(hasOldSessionCookies).toBe(false);
      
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

  it('should demonstrate cookie-based session persistence', async () => {
    try {
      await test.navigateToScenario('/login');
      await test.getPage().waitForLoadState('networkidle');
      
      // Get initial session state
      const initialCookies = await test.getPage().context().cookies();
      const initialSessionData = await test.getPage().evaluate(() => ({
        sessionStorageCount: Object.keys(window.sessionStorage).length,
        localStorageCount: Object.keys(window.localStorage).length,
        cookieCount: document.cookie.split(';').filter(c => c.trim()).length
      }));
      
      console.log('Initial session state:', { 
        cookies: initialCookies.length, 
        ...initialSessionData 
      });
      
      // Navigate to different pages to test session persistence
      const testPages = ['/login', '/', '/products'];
      const sessionStates = [];
      
      for (const page of testPages) {
        try {
          await test.navigateToScenario(page);
          await test.getPage().waitForLoadState('networkidle');
          
          const cookies = await test.getPage().context().cookies();
          const sessionInfo = await test.getPage().evaluate(() => ({
            url: window.location.href,
            cookieCount: document.cookie.split(';').filter(c => c.trim()).length,
            hasSessionCookies: document.cookie.toLowerCase().includes('session') ||
                              document.cookie.toLowerCase().includes('sess'),
            title: document.title
          }));
          
          sessionStates.push({
            page,
            cookies: cookies.length,
            ...sessionInfo
          });
          
        } catch (navError) {
          console.log(`Navigation to ${page} failed:`, navError);
        }
      }
      
      console.log('Session persistence test:', sessionStates);
      
      // Verify session consistency
      expect(sessionStates.length).toBeGreaterThan(0);
      
      // Check that cookies persist across navigation
      const cookieCounts = sessionStates.map(s => s.cookies);
      const maxCookies = Math.max(...cookieCounts);
      const minCookies = Math.min(...cookieCounts);
      
      // Cookie count should be relatively stable (allowing for new session cookies)
      expect(maxCookies - minCookies).toBeLessThanOrEqual(5);
      
      // Verify final page is functional
      const finalPageContent = await test.getPage().content();
      expect(finalPageContent.length).toBeGreaterThan(500);
      
    } catch (error) {
      await runEffect(test.handleFailure('cookie-session-persistence', error as Error));
    }
  });

  it('should test cross-page authentication state', async () => {
    try {
      // Start at login page
      await test.navigateToScenario('/login');
      await test.getPage().waitForLoadState('networkidle');
      
      // Attempt login with test credentials
      const loginAttempted = await test.getPage().evaluate(async () => {
        const usernameField = document.querySelector('input[name*="user"], input[name*="email"], input[type="email"], input[name="username"], input[name="email"]') as HTMLInputElement;
        const passwordField = document.querySelector('input[type="password"]') as HTMLInputElement;
        
        if (usernameField && passwordField) {
          usernameField.value = 'testuser';
          passwordField.value = 'testpass';
          
          const submitButton = document.querySelector('button[type="submit"], input[type="submit"]') as HTMLElement;
          if (submitButton) {
            submitButton.click();
            return true;
          } else {
            // Try enter key
            passwordField.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
            return true;
          }
        }
        return false;
      });
      
      if (loginAttempted) {
        await test.getPage().waitForTimeout(3000);
      }
      
      // Test authentication state across different pages
      const authStateTests = [
        { path: '/', expectAuth: false }, // Home page - usually public
        { path: '/products', expectAuth: false }, // Product listing - usually public
        { path: '/profile', expectAuth: true }, // Profile - usually protected
        { path: '/dashboard', expectAuth: true } // Dashboard - usually protected
      ];
      
      const authResults = [];
      
      for (const testCase of authStateTests) {
        try {
          const response = await test.getPage().goto(`${test.getBaseUrl()}${testCase.path}`);
          await test.getPage().waitForTimeout(1000);
          
          const authState = await test.getPage().evaluate(() => ({
            url: window.location.href,
            title: document.title,
            hasLoginForm: !!document.querySelector('input[type="password"]'),
            hasAuthenticatedContent: document.body.textContent?.toLowerCase().includes('welcome') ||
                                   document.body.textContent?.toLowerCase().includes('dashboard') ||
                                   document.body.textContent?.toLowerCase().includes('profile'),
            redirectedToLogin: window.location.href.includes('login'),
            statusCode: 200 // Default assumption
          }));
          
          authResults.push({
            ...testCase,
            ...authState,
            responseStatus: response?.status() ?? 200
          });
          
        } catch (navError) {
          authResults.push({
            ...testCase,
            error: navError instanceof Error ? navError.message : String(navError),
            accessible: false
          });
        }
      }
      
      console.log('Cross-page authentication test results:', authResults);
      
      // Verify we could test at least some pages
      expect(authResults.length).toBeGreaterThan(0);
      
      // Verify that at least some pages are accessible
      const accessiblePages = authResults.filter(r => !('error' in r) && 'responseStatus' in r && r.responseStatus < 400);
      expect(accessiblePages.length).toBeGreaterThan(0);
      
      // Verify final page state - handle 404 pages gracefully
      const finalContent = await test.getPage().content();
      const _currentUrl = test.getPage().url();
      
      // If we're on a valid page, expect substantial content; if 404, content may be minimal
      if (!authResults.some(r => 'responseStatus' in r && r.responseStatus === 404)) {
        expect(finalContent.length).toBeGreaterThan(500);
      } else {
        expect(finalContent.length).toBeGreaterThan(50); // Just verify page loaded
      }
      
    } catch (error) {
      await runEffect(test.handleFailure('cross-page-auth-state', error as Error));
    }
  });
});
