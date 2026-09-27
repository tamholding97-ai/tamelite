// Shared choices for a card type's look (the card-type form and the Subscription Plans page).

/** Card colours to pick from; the card preview is a gradient of the chosen colour. */
export const CARD_COLORS = ["#11718C", "#0E3A4A", "#1F2937", "#5B6B7A", "#B7791F", "#8A5A2B", "#6F4FB0", "#B83280", "#2F855A", "#C53030"];

/** Suggested icons (any emoji can be typed instead). */
export const PLAN_ICONS = ["🎟️", "⭐", "👑", "💎", "🏆", "👪", "🌟", "🔥", "🎁", "💳"];
export const BENEFIT_ICONS = ["🍽️", "💰", "📱", "📞", "✨", "🏋️", "💆", "🛍️", "☕", "🎬", "🚗", "✈️", "🏨", "🎟️", "🎁", "⭐"];

/** Price after the discount, to the fils (2 decimals) — the same sum as dashboard-api. */
export const discounted = (price, percent) => Math.round(price * (100 - percent)) / 100;
