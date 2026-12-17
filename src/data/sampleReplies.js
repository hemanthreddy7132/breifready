/**
 * One sample client reply per sample request (keyed by the sample's id), so the whole reply loop
 * can be tried in two clicks. Each shows a different part of the loop.
 */
export const SAMPLE_REPLIES = {
  // Vague request: most answers arrive, two stay unsettled (hedged / asked).
  'sample-vague': {
    label: 'Client answers most questions',
    text: `Thanks for the questions!

We need 5 pages: Home, Services, About, Blog and Contact. Please build it on WordPress.
Features: contact form, newsletter signup and a booking calendar.
Deadline is March 15, 2027. Budget is $2,500.
We will provide all text and photos.
Maybe 2 rounds of revisions?
Hosting: we have no idea, can you advise?`,
  },
  // Store: answers, a changed deadline, a removed feature and new scope.
  'sample-store': {
    label: 'Client answers, changes the date and adds scope',
    text: `Hi again,

Hosting will be on Shopify and we already own mugcraft.com.
Done when 20 products are live and a test order succeeds.
Includes 2 rounds of revisions.
Actually the launch needs to move to July 1, 2026.
We no longer need discount codes.
We would also like a wishlist.`,
  },
  // Payment app: terse labelled answers, a constraint as new scope, one hedged answer.
  'sample-fintech': {
    label: 'Client replies with short labelled answers',
    text: `Screens: 12 screens
Design: follow our Figma file
Content: we will provide all copy and icons
Definition of done: passes an external security audit and is live in both app stores
Revisions: not sure yet, maybe 3
The app must comply with PCI DSS requirements.`,
  },
  // Complete brief: one contradiction only.
  'sample-complete': {
    label: 'Client changes the budget',
    text: `Looks good overall. One change from our side: Budget is $14,000 now, because we added the Billing screen work.`,
  },
};
