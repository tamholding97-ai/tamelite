"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { feedbackService, ticketsService } from "@/services/feedback.service";

export function useTicketList(query) {
  return useQuery({ queryKey: ["support-tickets", "list", query], queryFn: () => ticketsService.list(query), placeholderData: keepPreviousData, refetchInterval: 60_000 });
}

/** The counts (the menu badge too): checked every minute. */
export function useTicketStats({ enabled = true } = {}) {
  return useQuery({ queryKey: ["support-tickets", "stats"], queryFn: ticketsService.stats, refetchInterval: 60_000, enabled });
}

export function useTicketAssignees() {
  return useQuery({ queryKey: ["support-tickets", "assignees"], queryFn: ticketsService.assignees, staleTime: 5 * 60_000 });
}

export function useTicket(id) {
  const locale = useLocale();
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ["support-tickets", "ticket", id, locale],
    queryFn: async () => {
      const data = await ticketsService.get(id);
      // Opening it read it: the counts change
      queryClient.invalidateQueries({ queryKey: ["support-tickets", "stats"] });
      return data;
    },
    enabled: Boolean(id),
    refetchInterval: 30_000,
  });
}

function useTicketMutation(fn) {
  const queryClient = useQueryClient();
  const locale = useLocale();
  return useMutation({
    mutationFn: fn,
    onSuccess: (ticket) => {
      queryClient.setQueryData(["support-tickets", "ticket", ticket.id, locale], ticket);
      queryClient.invalidateQueries({ queryKey: ["support-tickets", "list"] });
      queryClient.invalidateQueries({ queryKey: ["support-tickets", "stats"] });
    },
  });
}

export const useUpdateTicket = () => useTicketMutation(({ id, ...payload }) => ticketsService.update(id, payload));
export const useReplyTicket = () => useTicketMutation(({ id, ...payload }) => ticketsService.reply(id, payload));
export const useNoteTicket = () => useTicketMutation(({ id, ...payload }) => ticketsService.note(id, payload));

// ---------------------------------------------------------------- one-way feedback (no reply)

export function useAppFeedbackList(query, { enabled = true } = {}) {
  return useQuery({ queryKey: ["app-feedback", "list", query], queryFn: () => feedbackService.list(query), placeholderData: keepPreviousData, refetchInterval: 60_000, enabled });
}

/** Mark one ({ id, reviewed }) or several ({ ids, reviewed }) as reviewed, or not. */
export function useReviewFeedback() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ids, reviewed }) => (ids ? feedbackService.reviewMany(ids, reviewed) : feedbackService.review(id, reviewed)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["app-feedback"] }),
  });
}
