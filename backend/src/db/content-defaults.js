// Default website content. These are the words and pictures the site shipped
// with, so a fresh install looks exactly like the original design.
//
// The backend copies each section into the site_content table the first time
// it starts (see migrate.js). After that the owner edits it in the admin
// dashboard under Website Management, and the database is the only source.
//
// The frontend keeps a generated copy (src/content/defaults.json) purely as an
// offline fallback while the API is loading. Regenerate it after editing this
// file:   node scripts/export-content-defaults.js

const U = (id, w) => `https://images.unsplash.com/${id}?w=${w}&q=80`;

const CONTENT_DEFAULTS = {
  global: {
    businessName: "Brow Beauty Hub",
    logoUrl: "",
    phone: "+61 424 638 413",
    email: "eyebrowbeautyhub@gmail.com",
    walkInPolicy: "No booking needed for brow shaping — walk in any time.",
    footerText:
      "Expert brow & lash treatments, advanced skin care and premium beauty services across Sydney.",
    footerHours: "Mon–Sat 9am–7pm · Sun 10am–5pm",
    footerTagline: "Precision brows. Flawless results.",
    copyright: "© 2026 Brow Beauty Hub",
    footerServiceLinks: [
      { text: "Threading", link: "/services" },
      { text: "Eyelash extensions", link: "/services" },
      { text: "Facials", link: "/services" },
      { text: "Waxing", link: "/services" },
    ],
    socials: {
      instagram: "https://www.instagram.com/eyebrowbeautyhub/",
      facebook: "https://www.facebook.com/eyebrowbeautyhub/",
      tiktok: "https://www.tiktok.com/tag/browbeautyhub",
    },
  },

  announcement: {
    enabled: false,
    text: "",
    linkText: "",
    link: "",
  },

  popup: {
    enabled: true,
    eyebrow: "Limited Offer",
    titleLine1: "GET 10% OFF",
    titleLine2: "YOUR FIRST ORDER",
    text: "Sign up and we'll send your discount code straight to your inbox.",
    buttonText: "CLAIM DISCOUNT",
    thanksText: "Your discount code will be emailed to you shortly.",
    legal: "By signing up, you agree to receive marketing emails from Brow Beauty Hub.",
    delaySeconds: 1.2,
  },

  home: {
    sections: [
      { key: "intro", label: "About the studio (intro)", visible: true },
      { key: "glimpse", label: "Treatment highlights", visible: true },
      { key: "offers", label: "Special offers", visible: true },
      { key: "services", label: "Salon treatments", visible: true },
      { key: "shop", label: "Featured products", visible: true },
      { key: "reviews", label: "Client reviews", visible: true },
      { key: "about", label: "Who we are", visible: true },
      { key: "booking", label: "Book with us", visible: true },
      { key: "locations", label: "Find us across Sydney", visible: true },
    ],
    hero: {
      videoUrl: "/Final_5sec.mp4",
      imageUrl: "",
      badge: "Welcome to Brow Beauty Hub · Sydney",
      titleLine1: "Precision brows.",
      titleEmphasis: "Flawless",
      titleLine2: "results.",
      blurb:
        "Expert brow & lash treatments, advanced skin care and premium beauty services — delivered with precision and care across Sydney.",
      primaryButton: { text: "Book now", link: "/book" },
      secondaryButton: { text: "Our services →", link: "/services" },
      openLabel: "Open today",
      openHours: "9am – 7pm",
      openNote: "Walk-ins welcome",
    },
    intro: {
      eyebrow: "About the studio",
      sentence:
        "Brow Beauty Hub is a Sydney studio of precision artists who read bone structure before touching a single hair — turning ninety careful minutes into six weeks of ease.",
      pills: [
        { after: 8, image: U("photo-1616683693504-3ea7e9ad6fec", 300), alt: "Brow macro" },
        { after: 20, image: U("photo-1570172619644-dfd03ed5d881", 300), alt: "Studio detail" },
      ],
      note:
        "Four studios across Roselands, Hurstville and Hornsby. One artist per guest, start to finish, every single appointment.",
    },
    glimpse: {
      cards: [
        {
          chip: "Brows",
          titleLine1: "Mapped to bone",
          titleLine2: "structure, not trend",
          text: "Calipers and thread before a single hair moves.",
          style: "ink",
          image: "",
          link: "/lookbook",
        },
        {
          chip: "Lashes",
          titleLine1: "Built lash by lash,",
          titleLine2: "never in a strip",
          text: "Classic through mega volume, weighted to your natural line.",
          style: "photo",
          image: U("photo-1616683693504-3ea7e9ad6fec", 800),
          link: "/lookbook",
        },
        {
          chip: "Skin",
          titleLine1: "Skin read first,",
          titleLine2: "treated second",
          text: "Hydrafacial, dermaplaning and LED, chosen per face.",
          style: "photo",
          image: U("photo-1570172619644-dfd03ed5d881", 800),
          link: "/lookbook",
        },
        {
          chip: "Henna",
          titleLine1: "Colour matched",
          titleLine2: "two shades under",
          text: "Plant-based pigment that stains the skin beneath.",
          style: "pale",
          image: "",
          link: "/lookbook",
        },
      ],
      ctaNote: "Recent work · four studios",
      ctaButton: { text: "Open the lookbook", link: "/lookbook" },
    },
    offers: {
      eyebrow: "Special offers",
      title: "This month at",
      titleEmphasis: "the studio",
      items: [],
    },
    services: {
      eyebrow: "The experience",
      title: "Salon",
      titleEmphasis: "treatments",
      // {count} is replaced with the number of bookable treatments.
      buttonText: "View all {count} services →",
      // Treatment numbers to feature, in order. Empty = one from each of the
      // first categories.
      featured: [],
      cardLinkText: "Know more →",
    },
    shop: {
      eyebrow: "Our products",
      title: "Shop",
      titleEmphasis: "premium",
      titleEnd: "beauty",
      text:
        "Take the Brow Beauty Hub experience home — brow, lash and skin care chosen to maintain your results.",
      buttonText: "Visit full shop →",
    },
    reviews: {
      eyebrow: "Client love",
      titleLine1: "What our clients",
      titleEmphasis: "are saying",
      ratingText: "4.9 average across 5,000+ clients",
    },
    about: {
      mainImage: U("photo-1560066984-138dadb4c035", 900),
      mainImageAlt: "Salon interior",
      accentImage: U("photo-1522337360788-8b13dee7a37e", 500),
      accentImageAlt: "Therapist at work",
      badgeValue: "8+",
      badgeLabel: "Years of excellence",
      eyebrow: "Who we are",
      titleLine1: "Dedicated to beauty,",
      titleEmphasis: "driven by precision",
      paragraph1:
        "A dedicated team of experienced beauty professionals committed to delivering high-quality, results-driven treatments.",
      paragraph2:
        "Our focus is on enhancing natural beauty through precision techniques, premium products and personalised care in a clean and welcoming environment. We pride ourselves on consistency, attention to detail, and creating a relaxing experience for every client who walks through our doors.",
      missionTitle: "Our mission",
      missionText:
        "To enhance every client's natural beauty through precision techniques, premium products and a deeply personalised experience — delivered consistently across all of our Sydney locations.",
      values: [
        "Precision techniques",
        "Premium products",
        "Clean & hygienic",
        "Personalised care",
        "Results-driven",
        "Consistent standards",
      ],
      button: { text: "Read our full story →", link: "/about" },
    },
    booking: {
      eyebrow: "Book with us",
      titleLine1: "Ready to book your",
      titleEmphasis: "appointment?",
      text:
        "Select your preferred location, service and date online — or call us directly. Walk-ins welcome, subject to availability.",
      primaryButton: { text: "Book an appointment", link: "/book" },
      secondaryButton: { text: "View all locations", link: "/locations" },
      contactRows: [
        {
          label: "Call us",
          value: "Roselands 0426 962 461 · Hurstville 0414 205 503 · Hornsby 02 8417 0814",
          mark: "☏",
        },
        { label: "4 studios", value: "Roselands · Hurstville Level 2 & 3 · Hornsby", mark: "✳" },
        { label: "Opening hours", value: "Mon–Sat 9am – 7pm · Sun 10am – 5pm", mark: "◷" },
      ],
    },
    locations: {
      title: "Find us",
      titleEmphasis: "across Sydney",
      text: "Four studios, one standard of care.",
      buttonText: "All studio details →",
    },
  },

  about: {
    title: "Our",
    titleEmphasis: "story",
    lede: "One chair, one artist, one guest at a time — since 2018. Four studios later, that has not changed.",
    storyImage: U("photo-1600948836101-f9ffda59d250", 1400),
    storyImageAlt: "Brow Beauty Hub studio floor",
    quote: "“We would rather run late than rush a shape. That is the whole philosophy.”",
    quoteBy: "Founder · Roselands",
    historyEyebrow: "How we got here",
    historyTitle: "Eight years,",
    historyTitleEmphasis: "four studios",
    historyText:
      "We grew by referral, not advertising. Every new studio opened because the last one had a waitlist we could not honour.",
    milestones: [
      {
        year: "2018",
        title: "One chair in Roselands",
        text: "Threading and brow shaping only, six days a week, entirely by word of mouth.",
      },
      {
        year: "2020",
        title: "Lashes and skin added",
        text: "Two specialist therapists joined and the service menu doubled — the waitlist did not shrink.",
      },
      {
        year: "2023",
        title: "Hurstville, twice over",
        text: "Level 2 opened in autumn and filled so quickly that Level 3 followed within the year.",
      },
      {
        year: "2026",
        title: "Four studios, one standard",
        text: "Hornsby opened with the same rule as the first chair: one artist per guest, start to finish.",
      },
    ],
    teamTitle: "The",
    teamTitleEmphasis: "people",
    teamText: "Ten specialists. One artist stays with you from consult to aftercare.",
    team: [
      { name: "Simran", role: "Founder · Brow artist", studio: "Roselands", image: U("photo-1616683693504-3ea7e9ad6fec", 600) },
      { name: "Aleena", role: "Lead lash technician", studio: "Hurstville", image: U("photo-1616683693504-3ea7e9ad6fec", 600) },
      { name: "Mei", role: "Skin therapist", studio: "Hornsby", image: U("photo-1570172619644-dfd03ed5d881", 600) },
      { name: "Ravneet", role: "Henna artist", studio: "Hurstville", image: U("photo-1487412947147-5cebf100ffc2", 600) },
    ],
    valuesEyebrow: "What we hold to",
    values: [
      { title: "Mapped, not guessed", text: "Calipers and a consultation before a single hair moves — shape follows bone structure." },
      { title: "One artist per guest", text: "The person who consults you finishes you. No hand-offs mid-appointment." },
      { title: "Clinical hygiene", text: "Single-use tools, hospital-grade sterilisation, documented between every guest." },
      { title: "Premium products only", text: "Professional lines we can stand behind — and sell you only if you need them." },
      { title: "Honest timing", text: "We book realistic windows so nobody is rushed, including the therapist." },
      { title: "Same across four studios", text: "Every artist trains in-house so the result does not depend on which centre you visit." },
    ],
    ctaTitle: "Come and see the",
    ctaTitleEmphasis: "difference",
    ctaText: "Book with any of our four Sydney studios — or drop in and we will find you a chair if we can.",
  },

  servicesPage: {
    title: "Every",
    titleEmphasis: "treatment",
    lede:
      "Each service is performed by a specialist therapist. Every treatment here is bookable online — prices confirmed at consultation.",
    bookButtonText: "Book this",
  },

  lookbook: {
    title: "The",
    titleEmphasis: "lookbook",
    lede:
      "Recent work from our Roselands, Hurstville and Hornsby studios. Browse for direction — every shape is mapped to one face.",
    filters: [
      { key: "Brow Services", label: "Brows" },
      { key: "Lash Services", label: "Lashes" },
      { key: "Skin Treatments", label: "Skin" },
      { key: "Henna", label: "Henna" },
    ],
    images: [
      { image: U("photo-1616683693504-3ea7e9ad6fec", 700), caption: "Brow threading & shaping", studio: "Roselands", category: "Brow Services", height: 380 },
      { image: U("photo-1616683693504-3ea7e9ad6fec", 700), caption: "Volume lash set", studio: "Hurstville", category: "Lash Services", height: 260 },
      { image: U("photo-1570172619644-dfd03ed5d881", 700), caption: "Hydrafacial", studio: "Hornsby", category: "Skin Treatments", height: 320 },
      { image: U("photo-1487412947147-5cebf100ffc2", 700), caption: "Brow henna", studio: "Hurstville", category: "Brow Services", height: 300 },
      { image: U("photo-1522337360788-8b13dee7a37e", 700), caption: "Lash lift & tint", studio: "Roselands", category: "Lash Services", height: 400 },
      { image: U("photo-1487412947147-5cebf100ffc2", 700), caption: "Brow & lash tint", studio: "Hornsby", category: "Brow Services", height: 270 },
      { image: U("photo-1487412947147-5cebf100ffc2", 700), caption: "Bridal henna", studio: "Hurstville", category: "Henna", height: 340 },
      { image: U("photo-1560066984-138dadb4c035", 700), caption: "Face waxing", studio: "Roselands", category: "Skin Treatments", height: 250 },
      { image: U("photo-1544161515-4ab6ce6db874", 700), caption: "Warm oil head massage", studio: "Hornsby", category: "Skin Treatments", height: 360 },
    ],
    buttonText: "Book this look",
  },

  locationsPage: {
    title: "Our",
    titleEmphasis: "studios",
    lede:
      "Four locations across Sydney, all inside major centres with parking and rail on the doorstep. Same team standards, same menu, same aftercare.",
    hoursLabel: "Opening hours",
    hoursMain: "Mon–Sat 9am – 7pm",
    hoursNote: "Sunday 10am – 5pm · Walk-ins subject to availability",
    policyTitle: "Cancellation policy",
    policyText:
      "In the event that you need to cancel your scheduled appointment with us, we ask that you please call us in advance as a courtesy to the staff member, so that we may possibly accommodate the needs of other clients. If you have an appointment for a Beauty Hub treatment, this time is reserved exclusively for you. Thank you!",
    ctaEyebrow: "Not sure which studio",
    ctaTitle: "Book the",
    ctaTitleEmphasis: "artist",
    ctaTitleEnd: ", not the address",
    ctaText:
      "Tell us the treatment and we will place you with the right specialist at the closest studio that has a chair.",
  },

  shopPage: {
    title: "The",
    titleEmphasis: "shop",
    lede:
      "The same products our therapists reach for in the studio — nothing on this shelf we would not use on you. Free pick-up from any of our four locations.",
    consultEyebrow: "Not sure what suits you",
    consultTitle: "Book a free product",
    consultTitleEmphasis: "consultation",
    consultText:
      "Ten minutes with a therapist, in studio or over the phone — we will build a routine around your treatment plan, not a shelf.",
    consultButton: { text: "Book a consult", link: "/book" },
    perks: [
      { mark: "✳", title: "Studio-tested only", text: "If it is not on our trolley, it is not on the shelf." },
      { mark: "☏", title: "Free studio pick-up", text: "Collect from Roselands, Hurstville or Hornsby the same day." },
      { mark: "◷", title: "Routine, not a haul", text: "Therapists will happily talk you out of what you do not need." },
    ],
  },

  faq: {
    title: "Frequently asked",
    titleEmphasis: "questions",
    lede: "Quick answers about bookings, payments, products and our studios.",
    items: [
      {
        question: "Do I need to book, or can I walk in?",
        answer:
          "Brow shaping and threading are walk-in friendly at every studio. Lash extensions, brow tattoo, facials, makeup and full body waxing need a booking so we can hold the right therapist for you.",
      },
      {
        question: "How do online payments work for bookings?",
        answer:
          "When you book online you can pay the full price, or a 20% deposit and the rest in the studio. Payments are processed securely by Stripe. Your appointment is confirmed as soon as the payment goes through.",
      },
      {
        question: "Can I change or cancel my appointment?",
        answer:
          "Yes. Use Manage booking with your reference code. See our cancellation policy for how much notice we need and when payments are refunded.",
      },
      {
        question: "Do you deliver products?",
        answer:
          "Yes, within Australia when delivery is switched on, or you can collect free from any of our studios. See the delivery policy for prices and timing.",
      },
    ],
  },

  policies: {
    privacy: {
      title: "Privacy policy",
      body:
        "Brow Beauty Hub collects the details you give us when you book an appointment, buy a product or sign up for offers: your name, email address, mobile number and, for deliveries, your address.\n\nWe use these details only to provide your appointment or order, to contact you about it, and, if you agreed, to send offers. We never sell your details.\n\nCard payments are handled by Stripe. We never see or store your card number.\n\nTo see, correct or delete the information we hold about you, email us at eyebrowbeautyhub@gmail.com.",
    },
    terms: {
      title: "Terms and conditions",
      body:
        "These terms apply to bookings and purchases made on this website. Prices are in Australian dollars and include GST where applicable.\n\nAppointments are subject to the cancellation policy. Products are subject to the delivery and refund policies.\n\nNothing in these terms limits your rights under the Australian Consumer Law.",
    },
    delivery: {
      title: "Delivery policy",
      body:
        "We deliver within Australia. Delivery prices and estimated delivery times are shown at checkout before you pay.\n\nYou can also choose free pick-up from any of our studios. We will email you when your order is ready to collect.\n\nOnce your order ships, we will email you the courier and tracking number.",
    },
    refund: {
      title: "Refund policy",
      body:
        "If a product arrives damaged or faulty, contact us within 14 days and we will replace or refund it.\n\nFor hygiene reasons, opened skincare and cosmetics cannot be returned for change of mind.\n\nRefunds are returned to the original payment method. Your rights under the Australian Consumer Law are not affected.",
    },
    cancellation: {
      title: "Cancellation policy",
      body:
        "In the event that you need to cancel your scheduled appointment with us, we ask that you please call us in advance as a courtesy to the staff member, so that we may possibly accommodate the needs of other clients.\n\nYou can reschedule online up to 24 hours before your appointment using your reference code. Cancellations made at least 24 hours ahead are refunded in full. Cancellations inside 24 hours forfeit the amount paid online, because the therapist's time is already reserved for you.",
    },
  },

  seo: {
    home: {
      title: "Brow Beauty Hub | Brows, Lashes & Skin in Sydney",
      description:
        "Precision brows, lash extensions, facials and waxing across four Sydney studios: Roselands, Hurstville and Hornsby. Book online.",
    },
    about: { title: "Our story | Brow Beauty Hub", description: "One chair, one artist, one guest at a time since 2018." },
    services: { title: "Treatments & prices | Brow Beauty Hub", description: "Every treatment, duration and price, bookable online." },
    lookbook: { title: "Lookbook | Brow Beauty Hub", description: "Recent brow, lash and skin work from our Sydney studios." },
    locations: { title: "Studios & opening hours | Brow Beauty Hub", description: "Find our Roselands, Hurstville and Hornsby studios." },
    shop: { title: "Shop | Brow Beauty Hub", description: "Professional brow, lash and skin care, delivered or collected in studio." },
    book: { title: "Book an appointment | Brow Beauty Hub", description: "Choose your studio, treatment, therapist and time online." },
    faq: { title: "FAQ | Brow Beauty Hub", description: "Answers about bookings, payments, products and our studios." },
  },
};

module.exports = { CONTENT_DEFAULTS };
