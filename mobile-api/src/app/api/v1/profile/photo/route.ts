import { removePhoto, uploadPhoto } from "@/modules/profile/profile.controller";

export const POST = uploadPhoto;
export const DELETE = removePhoto;
export const dynamic = "force-dynamic";
