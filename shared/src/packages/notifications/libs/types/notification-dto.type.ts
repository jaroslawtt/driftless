import { type z } from "zod";
import { type NotificationType } from "../constants/constants";
import {
  type notificationListQueryValidationSchema,
  type notificationListValidationSchema,
  type notificationPreferencesUpdateValidationSchema,
  type notificationPreferencesValidationSchema,
  type notificationUnreadCountValidationSchema,
  type notificationValidationSchema,
} from "../validation-schemas/validation-schemas";

type NotificationTypeValue =
  (typeof NotificationType)[keyof typeof NotificationType];
type NotificationListQueryDto = z.infer<
  typeof notificationListQueryValidationSchema
>;
type NotificationDto = z.infer<typeof notificationValidationSchema>;
type NotificationListResponseDto = z.infer<
  typeof notificationListValidationSchema
>;
type NotificationUnreadCountResponseDto = z.infer<
  typeof notificationUnreadCountValidationSchema
>;
type NotificationPreferencesUpdateRequestDto = z.infer<
  typeof notificationPreferencesUpdateValidationSchema
>;
type NotificationPreferencesResponseDto = z.infer<
  typeof notificationPreferencesValidationSchema
>;

export {
  type NotificationDto,
  type NotificationListQueryDto,
  type NotificationListResponseDto,
  type NotificationPreferencesResponseDto,
  type NotificationPreferencesUpdateRequestDto,
  type NotificationTypeValue,
  type NotificationUnreadCountResponseDto,
};
