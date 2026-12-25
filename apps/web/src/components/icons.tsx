import type { SVGProps } from 'react';

/** Stroke icons from the prototype: 24px grid, 1.8 stroke, round caps. */
function Icon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    />
  );
}

export const icons = {
  dashboard: (
    <Icon>
      <rect x="3.5" y="3.5" width="7" height="8" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="5" rx="1.5" />
      <rect x="13.5" y="11.5" width="7" height="9" rx="1.5" />
      <rect x="3.5" y="14.5" width="7" height="6" rx="1.5" />
    </Icon>
  ),
  inbox: (
    <Icon>
      <path d="M4 13.5h4.2l1.6 2.5h4.4l1.6-2.5H20" />
      <path d="M5.6 5.5h12.8L20 13.5V18a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18v-4.5z" />
    </Icon>
  ),
  channels: (
    <Icon>
      <path d="M9.5 14.5l5-5" />
      <path d="M11 6.5l1.2-1.2a4 4 0 0 1 5.6 5.6L16.5 12" />
      <path d="M13 17.5l-1.2 1.2a4 4 0 0 1-5.6-5.6L7.5 12" />
    </Icon>
  ),
  ai: (
    <Icon>
      <path d="M12 3.5l1.9 4.6 4.6 1.9-4.6 1.9L12 16.5l-1.9-4.6L5.5 10l4.6-1.9z" />
      <path d="M18.5 15.5l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8z" />
    </Icon>
  ),
  knowledge: (
    <Icon>
      <path d="M5 4.5h10.5a3 3 0 0 1 3 3v12H8a3 3 0 0 1-3-3z" />
      <path d="M5 16.5a3 3 0 0 1 3-3h10.5M9 8.5h5.5" />
    </Icon>
  ),
  team: (
    <Icon>
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M3.5 19.5c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8" />
      <path d="M15.5 5.6a3.2 3.2 0 0 1 0 5.8M17.5 14.9c1.6.6 2.7 2.2 3 4.6" />
    </Icon>
  ),
  analytics: (
    <Icon>
      <path d="M4 19.5h16" />
      <path d="M6.5 16V11M11 16V6.5M15.5 16v-3.5M20 16V9" />
    </Icon>
  ),
  billing: (
    <Icon>
      <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
      <path d="M3 10h18M7 15h3" />
    </Icon>
  ),
  moon: (
    <Icon width={17} height={17}>
      <path d="M20 14.2A8 8 0 1 1 9.8 4a6.4 6.4 0 0 0 10.2 10.2z" />
    </Icon>
  ),
};
