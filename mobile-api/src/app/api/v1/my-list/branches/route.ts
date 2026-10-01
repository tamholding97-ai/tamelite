import { likeBranchRoute, myBranches } from "@/modules/branches/branches.controller";

export const GET = myBranches;
export const POST = likeBranchRoute;
export const dynamic = "force-dynamic";
