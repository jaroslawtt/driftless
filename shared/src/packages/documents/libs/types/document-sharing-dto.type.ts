import { type z } from "zod";
import {
  type documentMemberResponse,
  type documentRoleUpdate,
  type documentSharingResponse,
  type shareLinkJoinResponse,
  type shareLinkResponse,
} from "../validation-schemas/document-sharing.validation-schema";

type DocumentRoleUpdateRequestDto = z.infer<typeof documentRoleUpdate>;

type ShareLinkResponseDto = z.infer<typeof shareLinkResponse>;

type DocumentMemberResponseDto = z.infer<typeof documentMemberResponse>;

type DocumentSharingResponseDto = z.infer<typeof documentSharingResponse>;

type ShareLinkJoinResponseDto = z.infer<typeof shareLinkJoinResponse>;

export {
  type DocumentMemberResponseDto,
  type DocumentRoleUpdateRequestDto,
  type DocumentSharingResponseDto,
  type ShareLinkJoinResponseDto,
  type ShareLinkResponseDto,
};
