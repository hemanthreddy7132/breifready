/**
 * Curated option menus grouped by detected project type.
 * Hard rule: Suggested options are NEVER added to the Brief automatically.
 * Only items ticked by the user appear in the separate "Chosen by user" section.
 */
export const PROJECT_TYPES = [
  {
    id: 'payment-kyc',
    label: 'Payment app with admin and KYC',
    description: 'Fintech, wallet, transfer, or payout product requiring identity verification and back-office controls.',
    keywords: ['kyc', 'aml', 'payment', 'payments', 'wallet', 'payout', 'escrow', 'remittance', 'fintech', 'stripe connect', 'identity verification'],
    groups: [
      {
        title: 'Screens & Flows',
        decisionKey: 'pageCount',
        options: [
          { id: 'pk-screen-onboarding', label: 'Sign up & KYC verification flow (ID + selfie)', isPageOrScreen: true, pageCountContribution: 2, note: '2 screens: account creation + document upload/status' },
          { id: 'pk-screen-wallet', label: 'User wallet & balance overview screen', isPageOrScreen: true, pageCountContribution: 1, note: '1 screen' },
          { id: 'pk-screen-send', label: 'Send / pay / transfer checkout screen', isPageOrScreen: true, pageCountContribution: 1, note: '1 screen' },
          { id: 'pk-screen-history', label: 'Transaction history & receipts screen', isPageOrScreen: true, pageCountContribution: 1, note: '1 screen' },
          { id: 'pk-screen-admin-kyc', label: 'Admin KYC review & approval queue', isPageOrScreen: true, pageCountContribution: 1, note: '1 admin screen' },
          { id: 'pk-screen-admin-ledger', label: 'Admin transaction monitoring & dispute view', isPageOrScreen: true, pageCountContribution: 1, note: '1 admin screen' },
        ],
      },
      {
        title: 'Core Compliance & Payment Decisions',
        decisionKey: 'featureList',
        options: [
          { id: 'pk-feat-provider', label: 'Third-party KYC provider integration (e.g., Persona, Sumsub, Stripe Identity)', isPageOrScreen: false, pageCountContribution: 0, note: 'Avoids building raw ID OCR in-house' },
          { id: 'pk-feat-2fa', label: 'Two-factor authentication (2FA) & session audit log', isPageOrScreen: false, pageCountContribution: 0, note: 'Security baseline' },
          { id: 'pk-feat-webhooks', label: 'Idempotent payment webhooks & ledger reconciliation', isPageOrScreen: false, pageCountContribution: 0, note: 'Prevents duplicate charges' },
        ],
      },
      {
        title: 'Users, Roles & Acceptance',
        decisionKey: 'usersRoles',
        options: [
          { id: 'pk-role-standard', label: 'Roles: End User, Compliance Reviewer, Super Admin', isPageOrScreen: false, pageCountContribution: 0, note: 'Clear RBAC separation' },
          { id: 'pk-dod-sandbox', label: 'Definition of done: Sandbox end-to-end KYC + test payment pass', isPageOrScreen: false, pageCountContribution: 0, note: 'Testable milestone' },
        ],
      },
    ],
  },
  {
    id: 'online-store',
    label: 'Online store',
    description: 'E-commerce storefront with catalog browsing, cart, checkout, and order management.',
    keywords: ['store', 'shop', 'shopping', 'sell', 'ecommerce', 'e-commerce', 'cart', 'checkout', 'products', 'catalog', 'shopify', 'woocommerce', 'merch'],
    groups: [
      {
        title: 'Storefront Pages',
        decisionKey: 'pageCount',
        options: [
          { id: 'os-page-home', label: 'Home / Featured collections page', isPageOrScreen: true, pageCountContribution: 1, note: '1 page' },
          { id: 'os-page-catalog', label: 'Product catalog with category & price filters', isPageOrScreen: true, pageCountContribution: 1, note: '1 page' },
          { id: 'os-page-pdp', label: 'Product detail page (variants, gallery, stock)', isPageOrScreen: true, pageCountContribution: 1, note: '1 template page' },
          { id: 'os-page-cart', label: 'Shopping cart & promo code drawer/page', isPageOrScreen: true, pageCountContribution: 1, note: '1 page' },
          { id: 'os-page-checkout', label: 'Checkout & order confirmation page', isPageOrScreen: true, pageCountContribution: 1, note: '1 page' },
          { id: 'os-page-policy', label: 'Shipping, returns & FAQ policy page', isPageOrScreen: true, pageCountContribution: 1, note: '1 page' },
        ],
      },
      {
        title: 'Store Operations & Platform',
        decisionKey: 'featureList',
        options: [
          { id: 'os-feat-stripe', label: 'Card + Apple Pay / Google Pay checkout (Stripe or Shopify)', isPageOrScreen: false, pageCountContribution: 0, note: 'Standard payment rails' },
          { id: 'os-feat-emails', label: 'Automated order confirmation & shipping notification emails', isPageOrScreen: false, pageCountContribution: 0, note: 'Transactional emails' },
          { id: 'os-feat-inventory', label: 'Admin inventory & order status dashboard', isPageOrScreen: false, pageCountContribution: 0, note: 'Back-office fulfillment' },
        ],
      },
      {
        title: 'Content & Revisions',
        decisionKey: 'contentSupply',
        options: [
          { id: 'os-content-csv', label: 'Client supplies product CSV, prices, and product photos', isPageOrScreen: false, pageCountContribution: 0, note: 'Clarifies catalog data owner' },
          { id: 'os-rev-2', label: 'Include 2 rounds of storefront design revisions', isPageOrScreen: false, pageCountContribution: 0, note: 'Caps revision scope' },
        ],
      },
    ],
  },
  {
    id: 'mobile-app',
    label: 'Mobile app',
    description: 'Native or cross-platform iOS / Android application with mobile-first screens and store release.',
    keywords: ['mobile app', 'ios', 'android', 'react native', 'flutter', 'app store', 'play store', 'iphone', 'smartphone'],
    groups: [
      {
        title: 'Mobile Screens',
        decisionKey: 'pageCount',
        options: [
          { id: 'ma-screen-auth', label: 'Onboarding, Login & Sign-up screens', isPageOrScreen: true, pageCountContribution: 2, note: '2 screens' },
          { id: 'ma-screen-home', label: 'Main Home / Feed screen', isPageOrScreen: true, pageCountContribution: 1, note: '1 screen' },
          { id: 'ma-screen-detail', label: 'Item detail / action screen', isPageOrScreen: true, pageCountContribution: 1, note: '1 screen' },
          { id: 'ma-screen-profile', label: 'User profile & settings screen', isPageOrScreen: true, pageCountContribution: 1, note: '1 screen' },
          { id: 'ma-screen-notif', label: 'Notifications center screen', isPageOrScreen: true, pageCountContribution: 1, note: '1 screen' },
        ],
      },
      {
        title: 'Platform & Release Decisions',
        decisionKey: 'platform',
        options: [
          { id: 'ma-plat-cross', label: 'Cross-platform build (iOS + Android via React Native / Flutter)', isPageOrScreen: false, pageCountContribution: 0, note: 'Single shared codebase' },
          { id: 'ma-feat-push', label: 'Push notifications (APNs + FCM)', isPageOrScreen: false, pageCountContribution: 0, note: 'Mobile engagement' },
          { id: 'ma-dod-store', label: 'Definition of done: TestFlight & Google Play internal track build', isPageOrScreen: false, pageCountContribution: 0, note: 'Clear release gate' },
        ],
      },
    ],
  },
  {
    id: 'dashboard',
    label: 'Dashboard',
    description: 'Internal or customer-facing analytics, reporting, or operations portal.',
    keywords: ['dashboard', 'analytics', 'admin panel', 'portal', 'metrics', 'kpi', 'reporting', 'charts', 'crm', 'saas'],
    groups: [
      {
        title: 'Dashboard Views',
        decisionKey: 'pageCount',
        options: [
          { id: 'db-screen-login', label: 'Login & password reset view', isPageOrScreen: true, pageCountContribution: 1, note: '1 screen' },
          { id: 'db-screen-overview', label: 'KPI summary & charts overview', isPageOrScreen: true, pageCountContribution: 1, note: '1 screen' },
          { id: 'db-screen-table', label: 'Filterable records table + detail drawer', isPageOrScreen: true, pageCountContribution: 1, note: '1 screen' },
          { id: 'db-screen-settings', label: 'Team members & settings screen', isPageOrScreen: true, pageCountContribution: 1, note: '1 screen' },
        ],
      },
      {
        title: 'Data & Access Features',
        decisionKey: 'featureList',
        options: [
          { id: 'db-feat-csv', label: 'CSV / PDF report export', isPageOrScreen: false, pageCountContribution: 0, note: 'Common stakeholder need' },
          { id: 'db-feat-rbac', label: 'Role-based access (Admin vs. Viewer)', isPageOrScreen: false, pageCountContribution: 0, note: 'Protects write actions' },
          { id: 'db-feat-api', label: 'Connect to existing REST / SQL data source', isPageOrScreen: false, pageCountContribution: 0, note: 'Clarifies backend source' },
        ],
      },
    ],
  },
  {
    id: 'website',
    label: 'Website',
    description: 'Marketing, portfolio, company, or landing website.',
    keywords: ['website', 'site', 'landing page', 'web page', 'portfolio', 'brochure', 'company site', 'blog'],
    groups: [
      {
        title: 'Website Pages',
        decisionKey: 'pageCount',
        options: [
          { id: 'ws-page-home', label: 'Home / Hero landing page', isPageOrScreen: true, pageCountContribution: 1, note: '1 page' },
          { id: 'ws-page-about', label: 'About / Team page', isPageOrScreen: true, pageCountContribution: 1, note: '1 page' },
          { id: 'ws-page-services', label: 'Services / Pricing page', isPageOrScreen: true, pageCountContribution: 1, note: '1 page' },
          { id: 'ws-page-contact', label: 'Contact page with inquiry form', isPageOrScreen: true, pageCountContribution: 1, note: '1 page' },
          { id: 'ws-page-blog', label: 'Blog / Case studies listing + article template', isPageOrScreen: true, pageCountContribution: 2, note: '2 pages' },
        ],
      },
      {
        title: 'Launch & Ownership Options',
        decisionKey: 'hostingDomain',
        options: [
          { id: 'ws-host-static', label: 'Static hosting on Vercel / Netlify + custom domain SSL', isPageOrScreen: false, pageCountContribution: 0, note: 'Low-maintenance hosting' },
          { id: 'ws-content-client', label: 'Client provides copy, photos, and logo before build starts', isPageOrScreen: false, pageCountContribution: 0, note: 'Prevents content delays' },
          { id: 'ws-rev-2', label: '2 rounds of design/content revisions + mobile QA', isPageOrScreen: false, pageCountContribution: 0, note: 'Defines revision limit' },
        ],
      },
    ],
  },
];
