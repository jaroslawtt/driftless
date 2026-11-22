import { type z } from "zod";
import {
  type accountPublicationsResponseValidationSchema,
  type documentPublicationResponseValidationSchema,
  type documentPublicationValidationSchema,
  type documentTrashResponseValidationSchema,
} from "../validation-schemas/validation-schemas";

type DocumentPublicationDto = z.infer<
  typeof documentPublicationValidationSchema
>;
type DocumentPublicationResponseDto = z.infer<
  typeof documentPublicationResponseValidationSchema
>;
type AccountPublicationsResponseDto = z.infer<
  typeof accountPublicationsResponseValidationSchema
>;
type DocumentTrashResponseDto = z.infer<
  typeof documentTrashResponseValidationSchema
>;

export {
  type AccountPublicationsResponseDto,
  type DocumentPublicationDto,
  type DocumentPublicationResponseDto,
  type DocumentTrashResponseDto,
};
