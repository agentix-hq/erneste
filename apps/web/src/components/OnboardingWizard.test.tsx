import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { OnboardingWizard } from './OnboardingWizard';

function render(initialStep: 1 | 2 | 3 | 4, hasOwner = false) {
  return renderToStaticMarkup(
    <OnboardingWizard
      hasOwner={hasOwner}
      signedIn={false}
      initialStep={initialStep}
      onComplete={() => {}}
    />,
  );
}

test('signup collects account details before asking for a password', () => {
  const account = render(1);
  expect(account).toContain('type="email"');
  expect(account).toContain('Your name');
  expect(account).not.toContain('type="password"');
  expect(account).toContain('onboarding-progress');
  expect(account).toContain('Harness');
  expect(account).toContain('Tools');
  expect(account).toContain('Already have an account?');
  expect(account).toContain('Sign in');

  const password = render(2);
  expect(password).toContain('Choose password');
  expect(password.match(/type="password"/g)).toHaveLength(2);
  expect(password).not.toContain('type="email"');
  expect(password).toContain('Back');
  expect(password).toContain('onboarding-progress');
  expect(password).toContain('Already have an account?');
});

test('existing owners sign in on one page without setup steps in header', () => {
  const login = render(1, true);
  expect(login).toContain('type="email"');
  expect(login.match(/type="password"/g)).toHaveLength(1);
  expect(login).not.toContain('Your name');
  expect(login).not.toContain('onboarding-progress');
  expect(login).not.toContain('Harness');
  expect(login).not.toContain('Tools');
  expect(login).toContain('Don&#x27;t have an account?');
  expect(login).toContain('Sign up');
});

test('all six Harnesses are available before migration', () => {
  expect(render(3).match(/aria-pressed=/g)).toHaveLength(6);
  expect(render(4)).toContain('Subpolar Plugin Registry');
});
