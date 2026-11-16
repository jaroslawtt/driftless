import { type z } from "zod";
import { type SpaceErrorCode } from "../constants/constants";
import { type documentMove } from "../validation-schemas/document-move.validation-schema";
import {
  type spaceCreate,
  type spaceFolderCreate,
  type spaceFolderRename,
  type spaceRename,
  type spaceRoleUpdate,
} from "../validation-schemas/space-request.validation-schema";
import {
  type space,
  type spaceFolder,
  type spaceLinkJoin,
  type spaceList,
  type spaceMember,
  type spaceSharing,
  type spaceShareLink,
} from "../validation-schemas/space-response.validation-schema";

type DocumentMoveRequestDto = z.output<typeof documentMove>;
type SpaceCreateRequestDto = z.output<typeof spaceCreate>;
type SpaceDto = z.infer<typeof space>;
type SpaceErrorCodeValue = (typeof SpaceErrorCode)[keyof typeof SpaceErrorCode];
type SpaceFolderCreateRequestDto = z.output<typeof spaceFolderCreate>;
type SpaceFolderDto = z.infer<typeof spaceFolder>;
type SpaceFolderRenameRequestDto = z.output<typeof spaceFolderRename>;
type SpaceLinkJoinResponseDto = z.infer<typeof spaceLinkJoin>;
type SpaceListResponseDto = z.infer<typeof spaceList>;
type SpaceMemberResponseDto = z.infer<typeof spaceMember>;
type SpaceRenameRequestDto = z.output<typeof spaceRename>;
type SpaceRoleUpdateRequestDto = z.output<typeof spaceRoleUpdate>;
type SpaceSharingResponseDto = z.infer<typeof spaceSharing>;
type SpaceShareLinkResponseDto = z.infer<typeof spaceShareLink>;

export {
  type DocumentMoveRequestDto,
  type SpaceCreateRequestDto,
  type SpaceDto,
  type SpaceErrorCodeValue,
  type SpaceFolderCreateRequestDto,
  type SpaceFolderDto,
  type SpaceFolderRenameRequestDto,
  type SpaceLinkJoinResponseDto,
  type SpaceListResponseDto,
  type SpaceMemberResponseDto,
  type SpaceRenameRequestDto,
  type SpaceRoleUpdateRequestDto,
  type SpaceSharingResponseDto,
  type SpaceShareLinkResponseDto,
};
