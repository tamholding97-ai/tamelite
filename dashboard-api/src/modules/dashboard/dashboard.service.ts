import type { Locale } from "@/config/constants";
import { localized } from "@/lib/locale";
import {
  countPendingCardRequests,
  findGrowth,
  findMemberStats,
  findPartnerStats,
  findRevenueStats,
  findSubscriptionCounts,
} from "./dashboard.repository";

const GROWTH_MONTHS = 9;
const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : 0);

/** Everything the Platform Overview screen shows, in the shape the dashboard expects. */
export async function getOverview(locale: Locale) {
  const [members, partners, revenue, growth, subscriptions, cardRequestsPending] = await Promise.all([
    findMemberStats(),
    findPartnerStats(),
    findRevenueStats(),
    findGrowth(GROWTH_MONTHS),
    findSubscriptionCounts(),
    countPendingCardRequests(),
  ]);

  const m = members!;
  const thisMonthRevenue = Number(revenue?.this_month ?? 0);
  const lastMonthRevenue = Number(revenue?.last_month ?? 0);

  return {
    activeMembers: m.active,
    monthlyRevenue: thisMonthRevenue,
    cardRequestsPending,
    kpis: {
      totalUsers: { value: m.total, changePct: ratio(m.joined_this_month, m.before_month), delta: m.joined_this_month },
      activatedCards: {
        value: m.cards_activated,
        activationRate: ratio(m.cards_activated, m.total),
        delta: m.activated_this_month,
      },
      partners: { value: partners?.active ?? 0, delta: partners?.added_this_month ?? 0 },
      // Waiting-list members who got a card this month leave the list
      waitingList: { value: m.waiting, converted: -m.activated_this_month },
      monthlyRevenue: {
        value: thisMonthRevenue,
        changePct: lastMonthRevenue > 0 ? (thisMonthRevenue - lastMonthRevenue) / lastMonthRevenue : 0,
      },
    },
    growth: growth.map((g) => ({ month: g.month, users: g.users, revenue: Number(g.revenue) })),
    subscriptions: subscriptions.map((s) => ({
      plan: s.key,
      name: localized(s as unknown as Record<string, unknown>, "name", locale),
      count: s.count,
    })),
  };
}
