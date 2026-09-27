// GET /api/v1/card-types is switched off for now: the app uses GET /api/v1/subscription-plans
// (members start on the Free card). To bring it back, restore the two lines below and remove the
// not-found answer.
// import { list } from "@/modules/card-types/card-types.controller";
// export const GET = list;
export { GET } from "../../[...path]/route";
export const dynamic = "force-dynamic";
