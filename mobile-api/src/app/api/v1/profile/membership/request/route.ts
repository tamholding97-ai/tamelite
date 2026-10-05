import { cancelRequest, openRequest } from "@/modules/profile/profile.controller";

export const GET = openRequest;
export const DELETE = cancelRequest;
export const dynamic = "force-dynamic";
