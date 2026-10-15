import {
  Award, BarChart3, Bell, Image, WalletCards, Bug, ClipboardList, FolderTree, Building2, CalendarClock, CreditCard, Crown, DollarSign, IdCard, Inbox, KeyRound, Layers, LayoutGrid, Link2,
  LockKeyhole, Map as MapIcon, Smartphone, MapPin, MapPinned, Megaphone, MessageSquare, Percent, Receipt, SearchCheck, Settings, Tag, TicketCheck, Timer, TrendingUp, UserCog,
} from "lucide-react";
import { FEEDBACK_NAV_KEY } from "@/lib/features";

// Sidebar structure from the Figma design, plus the Admin group (admins, roles, permissions).
// `group` -> messages nav.groups.<group>, `key` -> messages nav.items.<key>
// `permission` -> hidden unless the signed-in user has it (see useAuth().can)
// `superAdmin` -> only the super admin role sees it (the Super Admin section)
export const NAV_GROUPS = [
  {
    group: "platform",
    items: [
      { key: "overview", href: "/dashboard", icon: LayoutGrid },
      { key: "cardRequests", href: "/card-requests", icon: CreditCard, permission: "cardRequests.view" },
      { key: "members", href: "/members", icon: IdCard, permission: "members.view" },
      { key: "support", href: "/support", icon: MessageSquare, permission: "support.manage" },
      // Members' feedback (and support tickets, when switched on): a badge with how much feedback isn't reviewed yet
      { key: FEEDBACK_NAV_KEY, href: "/feedback", icon: Inbox, permission: "feedback.manage", badge: "feedback" },
      { key: "notifications", href: "/notifications", icon: Bell, permission: "notifications.send" },
    ],
  },
  {
    // The card a member buys: what it costs, how long it lasts, how it looks
    group: "cardsPlans",
    items: [
      { key: "cardTypes", href: "/card-types", icon: Layers, permission: "cardTypes.manage" },
      { key: "cardDesign", href: "/card-design", icon: WalletCards, permission: "cardTypes.manage" },
      { key: "subscriptionPlans", href: "/subscription-plans", icon: Crown, permission: "members.view" },
      { key: "periods", href: "/periods", icon: CalendarClock, permission: "cardTypes.manage" },
      { key: "certificates", href: "/certificates", icon: Award },
    ],
  },
  {
    // What members browse in the app
    group: "appContent",
    items: [
      { key: "categories", href: "/categories", icon: Tag, permission: "members.view" },
      { key: "subCategories", href: "/sub-categories", icon: FolderTree, permission: "members.view" },
      { key: "trendingCategories", href: "/trending-categories", icon: TrendingUp, permission: "categories.manage" },
      { key: "popularLocations", href: "/popular-locations", icon: MapPinned, permission: "locations.manage" },
    ],
  },
  {
    // The businesses: who they are, who wants to join, their banners
    group: "partners",
    items: [
      { key: "partners", href: "/partners", icon: Building2, permission: "partners.manage" },
      { key: "partnerApplications", href: "/partner-applications", icon: ClipboardList, permission: "partnerApplications.manage" },
      { key: "partnerPromotions", href: "/partner-promotions", icon: Image, permission: "promotions.manage" },
    ],
  },
  {
    // The deals, their use, and how often each can be used
    group: "offersRedemptions",
    items: [
      { key: "offers", href: "/offers", icon: Percent, permission: "offers.manage" },
      { key: "redemptions", href: "/redemptions", icon: Receipt, permission: "redemptions.manage" },
      { key: "redemptionRules", href: "/redemption-rules", icon: Timer, permission: "redemptionRules.manage" },
    ],
  },
  {
    group: "reports",
    items: [
      { key: "categoryUsage", href: "/reports/category-usage", icon: BarChart3, permission: "reports.view" },
      { key: "offerUse", href: "/reports/offer-use", icon: TicketCheck, permission: "reports.view" },
      { key: "locationReport", href: "/reports/locations", icon: MapIcon, permission: "reports.view" },
      { key: "searchInsights", href: "/reports/searches", icon: SearchCheck, permission: "reports.view" },
    ],
  },
  {
    group: "marketing",
    items: [{ key: "campaigns", href: "/campaigns", icon: Megaphone }],
  },
  {
    group: "finance",
    items: [
      { key: "payments", href: "/payments", icon: DollarSign },
    ],
  },
  {
    group: "admin",
    items: [
      { key: "admins", href: "/admins", icon: UserCog, permission: "users.view" },
      { key: "roles", href: "/roles", icon: KeyRound, permission: "roles.view" },
      { key: "permissions", href: "/permissions", icon: LockKeyhole, permission: "roles.view" },
    ],
  },
  {
    // Only the super admin: settings where a mistake affects every member at once
    group: "superAdmin",
    items: [{ key: "appVersions", href: "/app-versions", icon: Smartphone, superAdmin: true }],
  },
  {
    group: "system",
    items: [
      { key: "settings", href: "/settings", icon: Settings, permission: "settings.view" },
      { key: "errorLogs", href: "/error-logs", icon: Bug, permission: "errorLogs.view" },
      { key: "integrations", href: "/integrations", icon: Link2 },
      { key: "userTracking", href: "/user-tracking", icon: MapPin },
    ],
  },
];

const ALL_ROUTES = NAV_GROUPS.flatMap((g) => g.items);

export function findRoute(pathname) {
  return ALL_ROUTES.find((r) => pathname === r.href || pathname.startsWith(`${r.href}/`));
}
