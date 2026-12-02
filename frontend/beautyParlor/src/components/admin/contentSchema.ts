// Describes every editable part of the website in plain words, so Website
// Management can show proper labelled forms instead of raw data.

import type { ContentKey } from "../../api/adminApi";

export type Field =
  | { type: "text"; key: string; label: string; hint?: string; placeholder?: string }
  | { type: "textarea"; key: string; label: string; hint?: string; rows?: number }
  | { type: "image"; key: string; label: string; hint?: string; folder?: string }
  | { type: "video"; key: string; label: string; hint?: string }
  | { type: "link"; key: string; label: string; hint?: string }
  | { type: "button"; key: string; label: string }
  | { type: "toggle"; key: string; label: string; hint?: string }
  | { type: "number"; key: string; label: string; hint?: string; step?: number }
  | { type: "select"; key: string; label: string; options: { value: string; label: string }[] }
  | { type: "group"; key: string; label: string; hint?: string; fields: Field[] }
  | { type: "list"; key: string; label: string; hint?: string; itemLabel: string; titleKey?: string; fields: Field[] | "text"; newItem: unknown }
  | { type: "sections"; key: string; label: string; hint?: string }
  | { type: "treatments"; key: string; label: string; hint?: string };

export interface PageSchema {
  key: ContentKey;
  title: string;
  icon: string;
  intro: string;
  previewPath: string;
  fields: Field[];
}

const button = (key: string, label: string): Field => ({ type: "button", key, label });

export const CONTENT_PAGES: PageSchema[] = [
  {
    key: "home",
    title: "Homepage",
    icon: "fa-house",
    intro: "The main banner, every section on the homepage, which sections show, and their order.",
    previewPath: "/",
    fields: [
      { type: "sections", key: "sections", label: "Sections: show, hide and reorder", hint: "Use the arrows to change the order. Untick to hide a section." },
      {
        type: "group",
        key: "hero",
        label: "Main banner",
        fields: [
          { type: "video", key: "videoUrl", label: "Banner video", hint: "Plays once, muted. Leave empty to show the banner picture instead." },
          { type: "image", key: "imageUrl", label: "Banner picture", hint: "Shown while the video loads, or instead of it.", folder: "homepage" },
          { type: "text", key: "badge", label: "Small label above the heading" },
          { type: "text", key: "titleLine1", label: "Heading, first line" },
          { type: "text", key: "titleEmphasis", label: "Heading, second line (word in italics)" },
          { type: "text", key: "titleLine2", label: "Heading, second line (rest)" },
          { type: "textarea", key: "blurb", label: "Subheading", rows: 3 },
          button("primaryButton", "Main button"),
          button("secondaryButton", "Second button"),
          { type: "text", key: "openLabel", label: "Opening hours label" },
          { type: "text", key: "openHours", label: "Opening hours" },
          { type: "text", key: "openNote", label: "Opening hours note" },
        ],
      },
      {
        type: "group",
        key: "intro",
        label: "About the studio (intro)",
        fields: [
          { type: "text", key: "eyebrow", label: "Small heading" },
          { type: "textarea", key: "sentence", label: "Large sentence", rows: 3 },
          {
            type: "list",
            key: "pills",
            label: "Small round pictures inside the sentence",
            itemLabel: "Picture",
            titleKey: "alt",
            newItem: { after: 4, image: "", alt: "" },
            fields: [
              { type: "image", key: "image", label: "Picture", folder: "homepage" },
              { type: "text", key: "alt", label: "Description" },
              { type: "number", key: "after", label: "Show after word number" },
            ],
          },
          { type: "textarea", key: "note", label: "Note under the sentence", rows: 2 },
        ],
      },
      {
        type: "group",
        key: "glimpse",
        label: "Treatment highlights (four cards)",
        fields: [
          {
            type: "list",
            key: "cards",
            label: "Cards",
            itemLabel: "Card",
            titleKey: "chip",
            newItem: { chip: "", titleLine1: "", titleLine2: "", text: "", style: "photo", image: "", link: "/lookbook" },
            fields: [
              { type: "text", key: "chip", label: "Label" },
              { type: "text", key: "titleLine1", label: "Title, first line" },
              { type: "text", key: "titleLine2", label: "Title, second line" },
              { type: "textarea", key: "text", label: "Text", rows: 2 },
              {
                type: "select",
                key: "style",
                label: "Style",
                options: [
                  { value: "photo", label: "Photo background" },
                  { value: "ink", label: "Dark" },
                  { value: "pale", label: "Light" },
                ],
              },
              { type: "image", key: "image", label: "Photo (photo style only)", folder: "homepage" },
              { type: "link", key: "link", label: "Opens" },
            ],
          },
          { type: "text", key: "ctaNote", label: "Note under the cards" },
          button("ctaButton", "Button under the cards"),
        ],
      },
      {
        type: "group",
        key: "offers",
        label: "Special offers",
        hint: "Add offers to show a Special offers section. With no offers, the section stays hidden.",
        fields: [
          { type: "text", key: "eyebrow", label: "Small heading" },
          { type: "text", key: "title", label: "Heading" },
          { type: "text", key: "titleEmphasis", label: "Heading (word in italics)" },
          {
            type: "list",
            key: "items",
            label: "Offers",
            itemLabel: "Offer",
            titleKey: "title",
            newItem: { title: "", text: "", image: "", buttonText: "Book now", link: "/book" },
            fields: [
              { type: "text", key: "title", label: "Offer title" },
              { type: "textarea", key: "text", label: "Details", rows: 3 },
              { type: "image", key: "image", label: "Picture", folder: "homepage" },
              { type: "text", key: "buttonText", label: "Button text" },
              { type: "link", key: "link", label: "Button opens" },
            ],
          },
        ],
      },
      {
        type: "group",
        key: "services",
        label: "Salon treatments",
        fields: [
          { type: "text", key: "eyebrow", label: "Small heading" },
          { type: "text", key: "title", label: "Heading" },
          { type: "text", key: "titleEmphasis", label: "Heading (word in italics)" },
          { type: "text", key: "buttonText", label: "Button text", hint: "{count} shows the number of treatments." },
          { type: "treatments", key: "featured", label: "Featured treatments", hint: "Choose up to eight. With none chosen, one from each main category is shown." },
          { type: "text", key: "cardLinkText", label: "Card link text" },
        ],
      },
      {
        type: "group",
        key: "shop",
        label: "Featured products",
        hint: "Products marked “Feature on homepage” under Products are shown here.",
        fields: [
          { type: "text", key: "eyebrow", label: "Small heading" },
          { type: "text", key: "title", label: "Heading, start" },
          { type: "text", key: "titleEmphasis", label: "Heading (word in italics)" },
          { type: "text", key: "titleEnd", label: "Heading, end" },
          { type: "textarea", key: "text", label: "Text", rows: 2 },
          { type: "text", key: "buttonText", label: "Button text" },
        ],
      },
      {
        type: "group",
        key: "reviews",
        label: "Client reviews",
        hint: "The reviews themselves are managed under Reviews.",
        fields: [
          { type: "text", key: "eyebrow", label: "Small heading" },
          { type: "text", key: "titleLine1", label: "Heading" },
          { type: "text", key: "titleEmphasis", label: "Heading (in italics)" },
          { type: "text", key: "ratingText", label: "Rating text" },
        ],
      },
      {
        type: "group",
        key: "about",
        label: "Who we are",
        fields: [
          { type: "image", key: "mainImage", label: "Main picture", folder: "homepage" },
          { type: "text", key: "mainImageAlt", label: "Main picture description" },
          { type: "image", key: "accentImage", label: "Small picture", folder: "homepage" },
          { type: "text", key: "accentImageAlt", label: "Small picture description" },
          { type: "text", key: "badgeValue", label: "Badge number" },
          { type: "text", key: "badgeLabel", label: "Badge text" },
          { type: "text", key: "eyebrow", label: "Small heading" },
          { type: "text", key: "titleLine1", label: "Heading" },
          { type: "text", key: "titleEmphasis", label: "Heading (in italics)" },
          { type: "textarea", key: "paragraph1", label: "First paragraph", rows: 3 },
          { type: "textarea", key: "paragraph2", label: "Second paragraph", rows: 4 },
          { type: "text", key: "missionTitle", label: "Mission title" },
          { type: "textarea", key: "missionText", label: "Mission text", rows: 3 },
          { type: "list", key: "values", label: "Values (ticks)", itemLabel: "Value", fields: "text", newItem: "" },
          button("button", "Button"),
        ],
      },
      {
        type: "group",
        key: "booking",
        label: "Book with us",
        fields: [
          { type: "text", key: "eyebrow", label: "Small heading" },
          { type: "text", key: "titleLine1", label: "Heading" },
          { type: "text", key: "titleEmphasis", label: "Heading (in italics)" },
          { type: "textarea", key: "text", label: "Text", rows: 3 },
          button("primaryButton", "Main button"),
          button("secondaryButton", "Second button"),
          {
            type: "list",
            key: "contactRows",
            label: "Contact rows",
            itemLabel: "Row",
            titleKey: "label",
            newItem: { label: "", value: "", mark: "✳" },
            fields: [
              { type: "text", key: "label", label: "Label" },
              { type: "text", key: "value", label: "Text" },
              { type: "text", key: "mark", label: "Symbol" },
            ],
          },
        ],
      },
      {
        type: "group",
        key: "locations",
        label: "Find us across Sydney",
        hint: "Studio details come from Contact & Locations.",
        fields: [
          { type: "text", key: "title", label: "Heading" },
          { type: "text", key: "titleEmphasis", label: "Heading (in italics)" },
          { type: "text", key: "text", label: "Text" },
          { type: "text", key: "buttonText", label: "Button text" },
        ],
      },
    ],
  },
  {
    key: "about",
    title: "About Us",
    icon: "fa-heart",
    intro: "Your story, pictures, history, team and values.",
    previewPath: "/about",
    fields: [
      { type: "text", key: "title", label: "Heading" },
      { type: "text", key: "titleEmphasis", label: "Heading (in italics)" },
      { type: "textarea", key: "lede", label: "Introduction", rows: 2 },
      { type: "image", key: "storyImage", label: "Large picture", folder: "about" },
      { type: "text", key: "storyImageAlt", label: "Large picture description" },
      { type: "textarea", key: "quote", label: "Quote on the picture", rows: 2 },
      { type: "text", key: "quoteBy", label: "Quote by" },
      { type: "text", key: "historyEyebrow", label: "Company story: small heading" },
      { type: "text", key: "historyTitle", label: "Company story: heading" },
      { type: "text", key: "historyTitleEmphasis", label: "Company story: heading (in italics)" },
      { type: "textarea", key: "historyText", label: "Company story: text", rows: 3 },
      {
        type: "list",
        key: "milestones",
        label: "Milestones",
        itemLabel: "Milestone",
        titleKey: "year",
        newItem: { year: "", title: "", text: "" },
        fields: [
          { type: "text", key: "year", label: "Year" },
          { type: "text", key: "title", label: "Title" },
          { type: "textarea", key: "text", label: "Text", rows: 2 },
        ],
      },
      { type: "text", key: "teamTitle", label: "Team: heading" },
      { type: "text", key: "teamTitleEmphasis", label: "Team: heading (in italics)" },
      { type: "textarea", key: "teamText", label: "Team: text", rows: 2 },
      {
        type: "list",
        key: "team",
        label: "Team members",
        itemLabel: "Person",
        titleKey: "name",
        newItem: { name: "", role: "", studio: "", image: "" },
        fields: [
          { type: "text", key: "name", label: "Name" },
          { type: "text", key: "role", label: "Role" },
          { type: "text", key: "studio", label: "Studio" },
          { type: "image", key: "image", label: "Photo", folder: "team" },
        ],
      },
      { type: "text", key: "valuesEyebrow", label: "Values: small heading" },
      {
        type: "list",
        key: "values",
        label: "Business values",
        itemLabel: "Value",
        titleKey: "title",
        newItem: { title: "", text: "" },
        fields: [
          { type: "text", key: "title", label: "Title" },
          { type: "textarea", key: "text", label: "Text", rows: 2 },
        ],
      },
      { type: "text", key: "ctaTitle", label: "Closing banner: heading" },
      { type: "text", key: "ctaTitleEmphasis", label: "Closing banner: heading (in italics)" },
      { type: "textarea", key: "ctaText", label: "Closing banner: text", rows: 2 },
    ],
  },
  {
    key: "servicesPage",
    title: "Services page",
    icon: "fa-spa",
    intro: "The heading and introduction. Treatments, prices, pictures and durations are edited under Services; categories under Service Categories.",
    previewPath: "/services",
    fields: [
      { type: "text", key: "title", label: "Heading" },
      { type: "text", key: "titleEmphasis", label: "Heading (in italics)" },
      { type: "textarea", key: "lede", label: "Introduction", rows: 3 },
      { type: "text", key: "bookButtonText", label: "Book button text" },
    ],
  },
  {
    key: "lookbook",
    title: "Gallery & Lookbook",
    icon: "fa-images",
    intro: "Upload, replace, describe, reorder and remove gallery pictures.",
    previewPath: "/lookbook",
    fields: [
      { type: "text", key: "title", label: "Heading" },
      { type: "text", key: "titleEmphasis", label: "Heading (in italics)" },
      { type: "textarea", key: "lede", label: "Introduction", rows: 2 },
      {
        type: "list",
        key: "filters",
        label: "Filter buttons",
        hint: "Each picture's Category must match a filter's Category to appear under it.",
        itemLabel: "Filter",
        titleKey: "label",
        newItem: { key: "", label: "" },
        fields: [
          { type: "text", key: "label", label: "Button text" },
          { type: "text", key: "key", label: "Category" },
        ],
      },
      {
        type: "list",
        key: "images",
        label: "Pictures",
        itemLabel: "Picture",
        titleKey: "caption",
        newItem: { image: "", caption: "", studio: "", category: "", height: 320 },
        fields: [
          { type: "image", key: "image", label: "Picture", folder: "gallery" },
          { type: "text", key: "caption", label: "Description" },
          { type: "text", key: "studio", label: "Studio" },
          { type: "text", key: "category", label: "Category (for the filters)" },
          { type: "number", key: "height", label: "Height on screen (pixels)", step: 10 },
        ],
      },
      { type: "text", key: "buttonText", label: "Button text" },
    ],
  },
  {
    key: "locationsPage",
    title: "Contact & Locations",
    icon: "fa-location-dot",
    intro: "The Locations page text. Each studio's address, phone, hours, map and picture are edited below.",
    previewPath: "/locations",
    fields: [
      { type: "text", key: "title", label: "Heading" },
      { type: "text", key: "titleEmphasis", label: "Heading (in italics)" },
      { type: "textarea", key: "lede", label: "Introduction", rows: 3 },
      { type: "text", key: "hoursLabel", label: "Opening hours label" },
      { type: "text", key: "hoursMain", label: "Opening hours" },
      { type: "text", key: "hoursNote", label: "Opening hours note" },
      { type: "text", key: "policyTitle", label: "Policy box: title" },
      { type: "textarea", key: "policyText", label: "Policy box: text", rows: 4 },
      { type: "text", key: "ctaEyebrow", label: "Closing banner: small heading" },
      { type: "text", key: "ctaTitle", label: "Closing banner: heading start" },
      { type: "text", key: "ctaTitleEmphasis", label: "Closing banner: heading (in italics)" },
      { type: "text", key: "ctaTitleEnd", label: "Closing banner: heading end" },
      { type: "textarea", key: "ctaText", label: "Closing banner: text", rows: 2 },
    ],
  },
  {
    key: "shopPage",
    title: "Shop page",
    icon: "fa-bag-shopping",
    intro: "The shop's heading, consultation banner and perks. Products themselves are under Products.",
    previewPath: "/shop",
    fields: [
      { type: "text", key: "title", label: "Heading" },
      { type: "text", key: "titleEmphasis", label: "Heading (in italics)" },
      { type: "textarea", key: "lede", label: "Introduction", rows: 3 },
      { type: "text", key: "consultEyebrow", label: "Banner: small heading" },
      { type: "text", key: "consultTitle", label: "Banner: heading" },
      { type: "text", key: "consultTitleEmphasis", label: "Banner: heading (in italics)" },
      { type: "textarea", key: "consultText", label: "Banner: text", rows: 2 },
      button("consultButton", "Banner button"),
      {
        type: "list",
        key: "perks",
        label: "Perks",
        itemLabel: "Perk",
        titleKey: "title",
        newItem: { mark: "✳", title: "", text: "" },
        fields: [
          { type: "text", key: "mark", label: "Symbol" },
          { type: "text", key: "title", label: "Title" },
          { type: "textarea", key: "text", label: "Text", rows: 2 },
        ],
      },
    ],
  },
  {
    key: "global",
    title: "Logo, header & footer",
    icon: "fa-window-maximize",
    intro: "Your logo, business name, main phone and email, social media links and footer.",
    previewPath: "/",
    fields: [
      { type: "image", key: "logoUrl", label: "Logo", hint: "Leave empty to use the original logo.", folder: "logo" },
      { type: "text", key: "businessName", label: "Business name" },
      { type: "text", key: "phone", label: "Main phone number" },
      { type: "text", key: "email", label: "Main email address" },
      { type: "textarea", key: "walkInPolicy", label: "Walk-in note (booking page)", rows: 2 },
      { type: "textarea", key: "footerText", label: "Footer text", rows: 2 },
      { type: "text", key: "footerHours", label: "Footer opening hours" },
      { type: "text", key: "footerTagline", label: "Footer tagline" },
      { type: "text", key: "copyright", label: "Copyright line" },
      {
        type: "list",
        key: "footerServiceLinks",
        label: "Footer service links",
        itemLabel: "Link",
        titleKey: "text",
        newItem: { text: "", link: "/services" },
        fields: [
          { type: "text", key: "text", label: "Text" },
          { type: "link", key: "link", label: "Opens" },
        ],
      },
      {
        type: "group",
        key: "socials",
        label: "Social media",
        fields: [
          { type: "link", key: "instagram", label: "Instagram page" },
          { type: "link", key: "facebook", label: "Facebook page" },
          { type: "link", key: "tiktok", label: "TikTok page" },
        ],
      },
    ],
  },
  {
    key: "announcement",
    title: "Announcement bar",
    icon: "fa-bullhorn",
    intro: "A thin message across the top of every page, for promotions or notices.",
    previewPath: "/",
    fields: [
      { type: "toggle", key: "enabled", label: "Show the announcement" },
      { type: "text", key: "text", label: "Message" },
      { type: "text", key: "linkText", label: "Link text (optional)" },
      { type: "link", key: "link", label: "Link opens (optional)" },
    ],
  },
  {
    key: "popup",
    title: "Promotional popup",
    icon: "fa-gift",
    intro: "The sign-up offer that appears on a visitor's first visit. Sign-ups are listed under Offers and Discounts.",
    previewPath: "/",
    fields: [
      { type: "toggle", key: "enabled", label: "Show the popup" },
      { type: "text", key: "eyebrow", label: "Small heading" },
      { type: "text", key: "titleLine1", label: "Title, first line" },
      { type: "text", key: "titleLine2", label: "Title, second line" },
      { type: "textarea", key: "text", label: "Text", rows: 2 },
      { type: "text", key: "buttonText", label: "Button text" },
      { type: "textarea", key: "thanksText", label: "Thank-you message", rows: 2 },
      { type: "textarea", key: "legal", label: "Small print", rows: 2 },
      { type: "number", key: "delaySeconds", label: "Show after (seconds)", step: 0.5 },
    ],
  },
  {
    key: "faq",
    title: "Frequently asked questions",
    icon: "fa-circle-question",
    intro: "Questions and answers on the FAQ page.",
    previewPath: "/faq",
    fields: [
      { type: "text", key: "title", label: "Heading" },
      { type: "text", key: "titleEmphasis", label: "Heading (in italics)" },
      { type: "textarea", key: "lede", label: "Introduction", rows: 2 },
      {
        type: "list",
        key: "items",
        label: "Questions",
        itemLabel: "Question",
        titleKey: "question",
        newItem: { question: "", answer: "" },
        fields: [
          { type: "text", key: "question", label: "Question" },
          { type: "textarea", key: "answer", label: "Answer", rows: 4, hint: "Leave a blank line between paragraphs." },
        ],
      },
    ],
  },
  {
    key: "policies",
    title: "Policies",
    icon: "fa-scale-balanced",
    intro: "Privacy, terms and conditions, delivery, refund and cancellation policies. Leave a blank line between paragraphs.",
    previewPath: "/policies/privacy",
    fields: ["privacy", "terms", "delivery", "refund", "cancellation"].map(
      (key): Field => ({
        type: "group",
        key,
        label: { privacy: "Privacy policy", terms: "Terms and conditions", delivery: "Delivery policy", refund: "Refund policy", cancellation: "Cancellation policy" }[key] as string,
        fields: [
          { type: "text", key: "title", label: "Title" },
          { type: "textarea", key: "body", label: "Policy text", rows: 10 },
        ],
      })
    ),
  },
  {
    key: "seo",
    title: "SEO (Google)",
    icon: "fa-magnifying-glass",
    intro: "The title and short description Google and social media show for each page.",
    previewPath: "/",
    fields: ["home", "about", "services", "lookbook", "locations", "shop", "book", "faq"].map(
      (key): Field => ({
        type: "group",
        key,
        label: { home: "Homepage", about: "About Us", services: "Services", lookbook: "Lookbook", locations: "Locations", shop: "Shop", book: "Book online", faq: "FAQ" }[key] as string,
        fields: [
          { type: "text", key: "title", label: "Page title", hint: "About 50 to 60 characters." },
          { type: "textarea", key: "description", label: "Description", rows: 2, hint: "About 150 characters." },
        ],
      })
    ),
  },
];
