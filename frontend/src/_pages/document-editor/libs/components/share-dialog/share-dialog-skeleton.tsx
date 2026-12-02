"use client";
import { type DocumentPublicationDto } from "@shared/index";
import { type FC, type ReactNode } from "react";
import { SHARE_DIALOG_TEXT } from "../../constants/constants";
import { Skeleton } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";
import { type DocumentSharing } from "~/packages/documents/documents";

// What the loaded Share dialog will draw, as far as its height goes: the
// link's rows, the Publish to web section and one row per member.
type ShareDialogShape = {
  isLinkOn: boolean;
  // "none": web publishing is off, the section is not drawn.
  publication: "current" | "none" | "off" | "outdated";
  members: {
    canRemove: boolean;
    // The "Via <space>" line under the row, if the member has one.
    note: null | string;
  }[];
};

// The first opening knows nothing yet: the common case of a document not
// shared so far — the link off, Publish to web off, nobody else.
const DEFAULT_SHARE_DIALOG_SHAPE: ShareDialogShape = {
  isLinkOn: false,
  publication: "off",
  members: [],
};

// A list of hundreds of members would only make a skeleton longer than the
// dialog's own scroll; past this many rows the dialog grows once loaded.
const MAX_MEMBER_ROWS = 12;

const EMAIL_WIDTHS = ["w-40", "w-32", "w-44"] as const;

const getShareDialogShape = (
  sharing: DocumentSharing,
  publication: DocumentPublicationDto | null | undefined,
  isPublicationUnreadable: boolean,
): ShareDialogShape => {
  const getPublication = (): ShareDialogShape["publication"] => {
    if (isPublicationUnreadable || publication === null) {
      return "off";
    }

    if (publication === undefined) {
      return "none";
    }

    return publication.isCurrent ? "current" : "outdated";
  };

  return {
    isLinkOn: sharing.link !== null,
    publication: getPublication(),
    members: sharing.members
      .slice(0, MAX_MEMBER_ROWS)
      .map(({ directRole, space }) => ({
        canRemove: directRole !== null,
        note:
          space === null
            ? null
            : `Via ${space.name}${
                directRole === null
                  ? SHARE_DIALOG_TEXT.spaceOnly
                  : SHARE_DIALOG_TEXT.spaceAndDirect
              }`,
      })),
  };
};

const PULSE_CLASS = "motion-reduce:animate-none";

// A bar one line of the surrounding text high.
const Line: FC<{ className: string }> = ({ className }) => {
  return (
    <span className="flex h-[1lh] items-center">
      <Skeleton
        className={cn("h-[0.8em] rounded-sm", PULSE_CLASS, className)}
      />
    </span>
  );
};

// Words laid out unseen on a placeholder background: the line wraps where
// the loaded one does.
const Words: FC<{ children: ReactNode }> = ({ children }) => {
  return (
    <span
      className={cn(
        "animate-pulse rounded-sm bg-muted box-decoration-clone text-transparent select-none",
        PULSE_CLASS,
      )}
    >
      {children}
    </span>
  );
};

// A placeholder as wide as the button with this label.
const ButtonBone: FC<{ label: string }> = ({ label }) => {
  return (
    <Skeleton
      className={cn(
        "inline-flex h-[30px] shrink-0 items-center rounded-lg px-2.5 text-[12.5px] whitespace-nowrap text-transparent select-none",
        PULSE_CLASS,
      )}
    >
      {label}
    </Skeleton>
  );
};

const Bone: FC<{ className: string }> = ({ className }) => {
  return <Skeleton className={cn(PULSE_CLASS, className)} />;
};

// A role Select: its trigger's data-[size=default]:h-8 outranks the
// dialog's h-[30px], so it is 32px high.
const RoleBone: FC = () => {
  return <Bone className="h-8 w-[108px] rounded-lg" />;
};

// The label, its description and the switch: the first row of the link and
// of Publish to web.
const SwitchRow: FC<{
  row: string;
  labelWidth: string;
  description: string;
}> = ({ row, labelWidth, description }) => {
  return (
    <div
      data-skeleton-row={row}
      className="flex items-start justify-between gap-4"
    >
      <div className="flex flex-col gap-1">
        {/* The Label's text size drops its leading-none (tailwind-merge):
            the label is one line of the dialog's leading high. */}
        <span className="text-[13px]">
          <Line className={labelWidth} />
        </span>
        <p className="text-[12.5px]">
          <Words>{description}</Words>
        </p>
      </div>
      <Bone className="h-[18.4px] w-[32px] shrink-0 rounded-full" />
    </div>
  );
};

// A link field with its label and Copy link.
const FieldRow: FC<{ row: string; labelWidth: string }> = ({
  row,
  labelWidth,
}) => {
  return (
    <div data-skeleton-row={row} className="flex flex-col gap-1.5">
      <span className="text-[12.5px]">
        <Line className={labelWidth} />
      </span>
      <div className="flex min-w-0 items-center gap-2">
        <Bone className="h-[30px] min-w-0 flex-1 rounded-lg" />
        <ButtonBone label="Copy link" />
      </div>
    </div>
  );
};

type ShareDialogSkeletonProperties = {
  shape: ShareDialogShape;
  // The load failed: the skeleton keeps its room under the error, unseen.
  isHidden: boolean;
};

// The Share dialog while its sharing state loads: the loaded dialog's
// sections and rows, with the same classes and heights, and placeholders
// where the answer goes, so the dialog opens at the size it will keep. It
// draws the shape of the last load (the dialog's state outlives its
// content), or the common case on the first opening. Drawing only: a screen
// reader hears the status line next to it.
const ShareDialogSkeleton: FC<ShareDialogSkeletonProperties> = ({
  shape,
  isHidden,
}) => {
  const { isLinkOn, publication, members } = shape;

  return (
    <div
      data-share-skeleton=""
      aria-hidden="true"
      className={cn(
        "col-start-1 row-start-1 flex min-w-0 flex-col gap-5 text-[13px]",
        isHidden && "invisible",
      )}
    >
      <div data-share-section="link" className="flex flex-col gap-3">
        <SwitchRow
          row="link-switch"
          labelWidth="w-36"
          description={
            isLinkOn ? SHARE_DIALOG_TEXT.linkOn : SHARE_DIALOG_TEXT.linkOff
          }
        />
        {isLinkOn && (
          <>
            <div
              data-skeleton-row="link-role"
              className="flex items-center justify-between gap-3"
            >
              <span className="text-[12.5px]">
                <Line className="w-32" />
              </span>
              <RoleBone />
            </div>
            <FieldRow row="link-field" labelWidth="w-16" />
            <div data-skeleton-row="link-reset" className="flex justify-end">
              <ButtonBone label="Reset link" />
            </div>
          </>
        )}
      </div>

      {publication !== "none" && (
        <div
          data-share-section="publication"
          className="flex flex-col gap-3 border-t pt-4"
        >
          <SwitchRow
            row="publication-switch"
            labelWidth="w-24"
            description={
              publication === "off"
                ? SHARE_DIALOG_TEXT.publicationOff
                : SHARE_DIALOG_TEXT.publicationOn
            }
          />
          {publication !== "off" && (
            <>
              <FieldRow row="publication-field" labelWidth="w-16" />
              <p data-skeleton-row="publication-time" className="text-[12.5px]">
                <Line className="w-60" />
              </p>
            </>
          )}
          {publication === "outdated" && (
            <div
              data-skeleton-row="publication-update"
              className="flex flex-wrap items-center justify-between gap-2"
            >
              <p className="text-[12.5px]">
                <Words>{SHARE_DIALOG_TEXT.publicationOutdated}</Words>
              </p>
              <ButtonBone label="Update published version" />
            </div>
          )}
        </div>
      )}

      <div
        data-share-section="members"
        className="flex flex-col gap-2 border-t pt-4"
      >
        <div data-skeleton-row="members-heading" className="text-[12.5px]">
          <Line className="w-28" />
        </div>
        {members.length === 0 ? (
          <p data-skeleton-row="members-empty" className="text-[12.5px]">
            <Line className="w-32" />
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {members.map((member, index) => (
              <li
                // The rows are placeholders, in the order the last load had.
                key={index}
                data-skeleton-row="member"
                className="flex min-w-0 flex-col gap-0.5"
              >
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <Line
                    className={EMAIL_WIDTHS[index % EMAIL_WIDTHS.length] ?? ""}
                  />
                  <div className="flex shrink-0 items-center gap-1.5">
                    <RoleBone />
                    {member.canRemove && <ButtonBone label="Remove" />}
                  </div>
                </div>
                {member.note !== null && (
                  <p className="text-[12px] wrap-break-word">
                    <Words>{member.note}</Words>
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export {
  DEFAULT_SHARE_DIALOG_SHAPE,
  getShareDialogShape,
  ShareDialogSkeleton,
  type ShareDialogShape,
};
