// Parts that are built but switched off until the app has them. Change here and rebuild the dashboard.
export const FEATURES = {
  // Support tickets: members write to the team from the app and get replies (Feedback & Support ->
  // Support, the ticket pages, "Support tickets" on a member's page). Switch on together with
  // SUPPORT_TICKETS_ENABLED=true in the Mobile API. Off: the menu is just "Feedback".
  supportTickets: false,
};

// The menu item's name: messages nav.items.<key>
export const FEEDBACK_NAV_KEY = FEATURES.supportTickets ? "feedbackSupport" : "feedback";
