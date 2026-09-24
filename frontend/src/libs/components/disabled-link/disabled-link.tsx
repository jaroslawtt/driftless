import { type FC, type PropsWithChildren } from "react";

type Properties = PropsWithChildren<{
  className: string;
}>;

// A link to a screen that does not exist yet. With no href it is not in the
// tab order and goes nowhere; role and aria-disabled still announce it as a
// link that is unavailable. It looks like the design's link, not greyed out.
const DisabledLink: FC<Properties> = ({ className, children }) => {
  return (
    <a role="link" aria-disabled="true" className={className}>
      {children}
    </a>
  );
};

export { DisabledLink };
