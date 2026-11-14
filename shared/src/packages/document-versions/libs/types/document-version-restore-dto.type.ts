import { type z } from "zod";
import {
  type documentVersionRestorePreparationValidationSchema,
  type documentVersionRestoreResultValidationSchema,
  type documentVersionRestoreValidationSchema,
} from "../validation-schemas/validation-schemas";

type DocumentVersionRestorePreparationResponseDto = z.infer<
  typeof documentVersionRestorePreparationValidationSchema
>;
type DocumentVersionRestoreRequestDto = z.infer<
  typeof documentVersionRestoreValidationSchema
>;
type DocumentVersionRestoreResponseDto = z.infer<
  typeof documentVersionRestoreResultValidationSchema
>;

export {
  type DocumentVersionRestorePreparationResponseDto,
  type DocumentVersionRestoreRequestDto,
  type DocumentVersionRestoreResponseDto,
};
