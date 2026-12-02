import { Link } from "react-router-dom";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { isInternalLink } from "../lib/media";

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  to: string;
  children: ReactNode;
  // Reveal-on-scroll markers used by the site's animations.
  "data-reveal"?: string | number;
};

/**
 * A button link whose destination the owner sets in Website Management:
 * pages on this site use the router, anything else opens safely in a new tab.
 */
function SmartLink({ to, children, ...rest }: Props) {
  if (!to) return null;
  if (isInternalLink(to)) {
    return (
      <Link to={to} {...rest}>
        {children}
      </Link>
    );
  }
  return (
    <a href={to} target="_blank" rel="noopener noreferrer" {...rest}>
      {children}
    </a>
  );
}

export default SmartLink;
