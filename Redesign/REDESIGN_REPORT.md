# Redesign Report

Branch `redesign/ui-v2`, ready for review. It hasn't been merged or pushed. Scope: public site plus login/registration, plus the password-reset security fix (backend). Dashboard screens are untouched; they now load on demand.

## At a glance

| Check | Result |
|---|---|
| Production build | ✅ passes |
| Lint (`npm run lint`) | ✅ no new problems. 374 remain, all pre-existing (baseline was 388); no file has more than before. Changed backend files also have fewer problems than before |
| Type-check / tests | none configured for the frontend. The new password-reset flow passed 10/10 end-to-end checks against an in-memory database with email stubbed (details below). The existing backend upload test was not run (it writes to real Cloudinary/DB) |
| API requests per page (before vs after) | ✅ **24 of 30 identical; the other 6 are the intended fix**: Approvals (home), About and Gallery call the same endpoint and query, now on the real backend instead of `localhost:5000` |
| Console errors, page errors, failed requests | ✅ **zero on every public page** at 390 and 1440 (18 URLs including the reset page and footer deep links) |
| Internal links | ✅ every internal link on every public page resolves to its own route |
| Horizontal overflow at 360 / 390 / 768 / 1024 / 1280 / 1440 / 1920 | ✅ none on any route |
| Tap targets ≥ 44px on touch devices | ✅ all, except the dashboard-shared password-visibility toggle (see Follow-ups) |
| axe (WCAG 2.1 AA) at 390 and 1440 | ✅ no violations, except one heading-order issue inside the shared Terms component |
| New npm dependencies | **none** |

## Where things are

| What | Path |
|---|---|
| Before screenshots (pre-redesign, live data) | `Redesign/_baseline/<route>@1440.png`, `@390.png` |
| After screenshots | `Redesign/_final/<route>@1440.png`, `@390.png` |
| Side-by-side before/after sheets | `Redesign/_compare/<route>@1440.jpg`, `@390.jpg` |
| Image list with AI prompts and Pexels terms | **`Redesign/IMAGE_BRIEF.md`** |
| API request records | `Redesign/api-requests-before.json`, `Redesign/api-requests-after.json` |
| Lighthouse raw scores | `Redesign/lighthouse-before.txt`, `Redesign/lighthouse-after.txt` |
| Design system / audit / progress | `Redesign/DESIGN_SYSTEM.md`, `REDESIGN_AUDIT.md`, `REDESIGN_PROGRESS.md` |
| Re-run tools | `Redesign/_tools/shoot.mjs` (screenshots), `Redesign/_tools/api-requests.mjs` (API record) |

The three screenshot folders are git-ignored, since they're generated and large. They exist on this machine only. The Figma source files (`Redesign/Desktop.png`, `Redesign/Mobile.png`, renamed from `Moblie.png`) are committed so the design reference lives with the code; the `Redesign/` folder isn't part of the deployed site.

## Constants to check

Both are in `frontend/src/components/site/siteConfig.js`:

- `COACHING_CENTRE_URL = null`: while it's `null`, the Coaching Centre is **hidden** from the Institutions menu, so nobody lands on a link that goes nowhere. Set it to the page path (or an `https://` address) and it reappears automatically.
- `DESIGNER_CREDIT`: "Designed & developed by Code Hyphen" → `https://www.codehyphen.in/`.

## Before you deploy

1. **Deploy the backend first** (Render), then the frontend (Vercel). The new reset-password page needs the updated backend route.
2. On Render, check that **`FRONTEND_URL`** is your live address (e.g. `https://www.swagatodisha.com`). The reset email builds its link from it.
3. Check that the **Resend** keys (`RESEND_API_KEY`, `RESEND_FROM_EMAIL`) work in production, since reset links are sent by email. If sending fails, users still see the same "check your email" message (so accounts can't be probed), and the server logs the error.

## Fixed after review

1. **Password reset (security).** The old flow reset any account to a printed default password. Now:
   - "Forgot password" emails a **single-use link that expires in 30 minutes**. Only a SHA-256 hash of the token is stored.
   - The answer is the same whether or not the email has an account, so emails can't be probed.
   - Requests are limited to 3 per hour per visitor. Proxy trust is already set, so this counts real visitor IPs.
   - It works for students and agents (`User`) and for staff and super admins (`Admin`).
   - A new page at `/reset-password/:token` sets the new password: at least 8 characters, with a letter and a number. It clears any login lockout and invalidates older sessions.
   - The default passwords no longer appear anywhere in the UI.
   - **Verified** with the real route code against an in-memory database, with email stubbed so nothing was sent or written to live data. All 10 checks passed: unknown email, student, staff, rate limit, malformed link, weak password, valid reset, reuse blocked, expired link blocked, and only the hash stored.
2. **Approvals, About "Our Team" and Gallery** now use the shared API client, so they load from the real backend on the live site instead of `localhost:5000`.
3. **Footer links all go somewhere:**
   - Quick Links: About Us → `/about`, Programs → institutions section, Admissions → `/register`, Gallery → `/gallery`, Contact → `/contact`.
   - Each program link opens that institution's programs (`/?institution=…`).
   - Support: Student Portal → student login, Parent Portal → portal page with application tracking, Career Guidance → opens the Career Roadmap (`/?explore=career`).
   - Legal: Privacy Policy and Terms of Service → their pages.
   - **Removed:** "Scholarships", "FAQs" and "Cookie Policy", because no such pages exist. Add them back when there's content.
4. **Privacy Policy contact block:** the "[Contact Number]" and "[Institution Address]" placeholders, and the unused-domain email (`privacy@swagatgroup.edu.in`), are replaced with the site's official phone, address and email (`contact@swagatodisha.com`).
5. **Leadership photos restored** on About. Two were already in the project; `mnt_003.jpg` was recovered from git history. They're now bundled, so they can't go missing again.
6. **No 404s for missing photos:** image slots only request files that exist. Photos now go in `frontend/src/assets/images/redesign/` and get fingerprinted names, so they're cache-safe.
7. **Performance:**
   - The four dashboards load on demand. The main JavaScript bundle went from 2.2 MB to 388 kB (108 kB gzipped).
   - The fallback admission posters are now right-sized WebP: 7.6 MB → 0.5 MB, with text still crisp.
   - Homepage page weight went from 8.9 MB to 1.7 MB.

## Lighthouse (mobile, local production build)

| Page | Performance | Accessibility | Best practices | SEO | LCP |
|---|---|---|---|---|---|
| `/` | 46 → **59–63** | 100 → 100 | 100 → **100** | 91 → 92 | 6.7 s → 6.8–7.2 s |
| `/about` | 42 → **65** | 88 → **100** | 96 → 96 | 92 → 92 | 7.2 s → 6.3 s |
| `/contact` | 57 → **67** | 93 → **100** | 100 → 100 | 92 → 92 | 7.8 s → 5.6 s |
| `/login-portal` | 59 → **69** | 84 → **100** | 100 → 100 | 91 → 92 | 7.3 s → 5.3 s |

CLS is 0 everywhere, before and after.

Homepage page weight: **8.9 MB → 1.7 MB.** The score varies ±4 between runs.

LCP stays around 7 s in Lighthouse's simulated slow-4G test because this is a fully client-rendered app: nothing paints until the JavaScript runs. Lazy-loading the dashboards and shrinking images removed most of the weight. The next real step is pre-rendering the public pages (see Follow-ups).

## Entry screen: removed, destinations relocated

- `GatewayLoader` and its state are deleted. `/` opens the homepage directly. The screen had no URL of its own, so no redirect was needed.
- The six destinations now live in the **Institutions** menu: a dropdown on desktop, and an expandable group in the mobile menu.
  - "Swagat Odisha": this is now simply the homepage.
  - RCTI (external, opens in a new tab).
  - Public School Ghantiguda, Sargiguda, Lakhna. These now use relative links to the same pages, instead of hard-coded `https://www.swagatodisha.com/...`, so they also work on preview deployments.
  - Coaching Centre: hidden until `COACHING_CENTRE_URL` is set (see above).
- The three school pages are also still linked from the School card's modal, as before.

## What changed, page by page

**Shell (all marketing pages).**
- **Header:** transparent over the black top band and solid black once you scroll. It has the white Swagat logo, the glass pill navigation with the Institutions dropdown, and one "Login / Register" pill.
- **Mobile header:** a full-screen black menu, a centred logo and a Login pill. Register sits inside the menu.
- **Footer:** black, with the giant "Swagat Odisha" watermark.
- **Removed from every page:** the floating "Back to main website" button. About, Gallery, Contact, Send Message, the legal pages and the school pages all get the shared header and footer.
- **Added:** a "Skip to content" link.

**Homepage.**
- **Hero:** a new hero with the copy you supplied, three benefit chips, and two buttons (call, and scroll to courses).
- **Explore Swagat:** this is the old Quick Access section as four black tiles with blurred-gradient panes. The tiles follow the Figma mobile order on phones.
- **Admission posters:** the old banner's admin-uploaded posters now sit below Explore Swagat in a framed carousel. Posters are shown whole and never cropped.
- **Approvals & Recognitions:** a black band, shown only when there's data (there's none today).
- **Our Institutions:** 8 black cards, each with a photo slot, a gradient title and a ＋. The three modal levels are restyled.
- **Our Campuses:** map cards with a dotted backdrop. On phones the campus details sit beside the map, as in the Figma.
- **Why Choose Our Location:** a timeline with pastel badges, plus "Plan Your Visit" alongside it.
- **Get in touch with us:** a grey panel with the form on the left and the copy on the right, plus brand-coloured social tiles.

**Explore Swagat details (data unchanged).**
- **Documents panel:** it appears over the tile on hover as before. It now also opens on tap or Enter, and closes with Esc or a tap outside.
- **Document data:** loading, empty, the auto-scrolling list and blinking links all work as before.
- **Career Roadmap:** the modal is now a stepped timeline. Streams are black cards, paths are timeline nodes, and careers are rows with duration badges. "View N More Options" and the counselling call button are unchanged.

**About.** Black page hero, then:
- Mission/Vision as black cards and Values as outline cards.
- Journey as a centre-line timeline (single line on mobile).
- Leadership as black cards. Initials show when a photo is missing, which is true today for all three.
- Why Choose Us plus Achievements, then a black CTA band, then Our Team (only when there's data).

**Gallery.** Page hero, then:
- Category tabs, which are keyboard accessible.
- A grid of black-framed tiles, and a dark lightbox modal.
- The stats row and the CTA band.

**Contact.** A page hero, then the same contact section as the homepage.

**Send Message.**
- Page hero with the trust badges. Signed-in users also get "Back to Dashboard" there.
- A black Quick Contact card, and the form in a grey panel.

**Terms / Privacy.** A page hero and a readable single column. The Terms component itself isn't modified because the dashboard registration forms share it; it's wrapped by a new `TermsPage`.

**School pages (×3).**
- Photo hero with a location badge and two buttons.
- Features, programs (black cards), facilities, achievements and the contact band, all restyled.
- SEO tags (Helmet, structured data) are unchanged.

**Login portal, Login, Register, Forgot password.**
- A focused layout: a black brand bar with the logo and back-to-home, then content on light grey.
- The portal cards follow the Explore tile style. The Login page now shows which portal you're on ("Student Login", etc.).

**Floating contact button.** Black/glass instead of green, with labelled links. It's still hidden on dashboards, as before.

## Copy changes (old → new)

Marketing copy follows the AIDA rules now in `CLAUDE.md`. Factual and data content (institutions, courses, fees, notifications, roadmap, contact details, legal text) is unchanged.

| Where | Old | New |
|---|---|---|
| Homepage hero, eyebrow | — (banner images only) | Distance education for Odisha |
| Homepage hero, H1 | — | Your degree, start to finish. |
| Homepage hero, subheading | — | Affordable distance courses for students across Odisha, with real support from the day you enrol to the day you complete your course. |
| Homepage hero, chips | — | Affordable fees · Support from admission to completion · Study from anywhere in Odisha |
| Homepage hero, buttons | — | Let's book a call (dials +91 7855959544) · Explore courses (scrolls to Our Institutions) |
| Quick Access heading | Quick Access | Explore Swagat |
| Quick Access subtitle | Hover over cards to see available documents with blinking links | Everything you need, one click away. |
| Quick Access button | View All Resources | *(hidden: it had no action)* |
| Posters section (new) | — | **Admissions & updates** / The latest admission openings and announcements from Swagat, all in one place. *(my copy)* |
| Institutions heading | Our Institution Types | Our Institutions |
| Institutions subtitle | Discover our comprehensive range of educational institutions, each designed to provide specialized learning experiences and prepare students for successful careers. | Diverse pathways to academic excellence. |
| Locations heading | Our Locations | Our Campuses |
| Locations subtitle | Visit us at our state-of-the-art campuses in Sargiguda, Kantabanji, Balangir and Ghantiguda, Sinapali, Nuapada, Odisha | Inspiring spaces across Odisha. *(the addresses remain on each campus card)* |
| Contact heading | Get In Touch | Get in touch with us |
| Contact subtitle | We're here to help and answer any questions you might have. We look forward to hearing from you. | Have a question about a course or admission? Send us a message and our team will guide you, step by step. *(my copy; the old line is now the intro of the `/contact` page hero)* |
| Contact form card heading | Send Us a Message | kept, but visually hidden (the Figma has no heading there) |
| Contact form labels | Full Name *, Email Address *, … | same text, visually hidden (the Figma shows placeholders only); still read by screen readers |
| Footer copyright | © {year} Swagat Group of Institutions. All rights reserved. | © {year} Swagat Odisha. All rights reserved. |
| Footer credit (new) | — | Designed & developed by Code Hyphen |
| Header auth | "Login" and "Register" buttons | one pill: Login / Register |
| Institutions dropdown (new) | — | All institutions · Institution websites *(my microcopy)*, then the gateway's own names: RCTI / Swagat Odisha, Public School / Ghantiguda, … |
| Entry screen | Welcome to Swagat Odisha / Choose your destination to continue | *(removed with the screen)* |
| `/contact` page hero (new) | — | Contact Us / We're here to help and answer any questions you might have. We look forward to hearing from you. |
| `/terms-and-conditions` page hero (new) | — | Terms and Conditions |
| Auth pages, top bar (new) | — | Back to Home (same wording as the existing link on Login/Register) |
| Login portal | a second "Track Your Application" heading + "Enter your application ID or phone number to check your admission status instantly." wrapped around the tracker | removed as a duplicate. The tracker's own heading and fuller description stay. |
| About, "Learn More" button | Learn More | Learn More + screen-reader-only " about our institutions" (for link-text accessibility) |
| Skip link (new) | — | Skip to content |
| Carousel controls (new labels) | — | Previous poster / Next poster, Previous / Next (approvals) |
| Forgot password, intro | Enter your email address and we'll reset your password to the default value. | Enter the email you registered with and we'll send you a secure link to choose a new password. |
| Forgot password, button | Reset Password | Send reset link |
| Forgot password, result | Password Reset Initiated / Your password has been reset to the default value… + admin contact box + "Important Note" listing the default passwords | Check your email / (server message: "If an account exists for this email, we've sent a link… expires in 30 minutes.") / Didn't get it? Check your spam folder, or call us on +91 7855959544. |
| Reset password page (new) | — | Choose a new password / Use at least 8 characters, with a letter and a number. / Reset password → Password updated / Go to Login |
| Footer Support | Student Portal, Parent Portal, Career Guidance, Scholarships, FAQs | Student Portal, Parent Portal, Career Guidance (Scholarships and FAQs removed: no pages exist) |
| Footer legal row | Privacy Policy, Terms of Service, Cookie Policy | Privacy Policy, Terms of Service (Cookie Policy removed: no page exists) |
| Explore section headings | 📅 Time Tables & Schedules / 📢 Important Notifications / 📊 Results & Admissions / 🎯 Career Roadmap After 10th | Same words, emoji removed |
| Career stream headings | 🔬 Science Stream / 💼 Commerce Stream / 🎨 Arts & Humanities / 🔧 Vocational & Technical | Same words, emoji removed (each stream already shows its own icon) |
| School pages, card icons | Emoji (🌍 👨‍🏫 📚 🏫 🏆 📍 …) | Line icons; no text changed |
| Privacy Policy contact | Email: privacy@swagatgroup.edu.in / Phone: [Contact Number] / Address: [Institution Address] | Email: contact@swagatodisha.com / Phone: +91 7855959544 / Address: Sargiguda, PO - Sargul, PS - Kantabanji, Balangir, Odisha, Pin-767039 |

Headings that were split into coloured spans (e.g. "Our <span>Values</span>") keep exactly the same words.

### Homepage posters, rebuilt in the site theme (old → new)

The live posters were replaced by 7 posters in landscape and portrait, built from real type by `Redesign/_tools/posters/render.mjs`. Their wording is kept from the old posters except for the items below. Please confirm the items marked **check**.

| Where | Old | New |
|---|---|---|
| Posters section, subtitle | The latest admission openings and announcements from Swagat, all in one place. | Latest openings and announcements. |
| Posters section, hint (new) | — | Tap a poster to see it full screen |
| Full-screen view, title (new) | — | Poster 1 of 7 |
| Admission Open BBA/BCA/BSW/BHM/BTM, phone | 785595544 (9 digits) | +91 78559 59544 |
| Courses Offered, phone | 78559595444 (11 digits) | +91 78559 59544 |
| OSBME 2026–27, label | Adress | Address |
| Bangomunda poster, spelling | Swagat Group of Institution; Dist-Bolangir | Swagat Group of Institutions; Dist – Balangir |
| Bangomunda poster, contact (added) | no phone number | +91 78559 59544, from the site's contact details |
| OSBME April 2027, address | PS-Sinalali | PS – Sinapali, matching the campus address on the site |
| 10th & +2 2027–28, Arts / Humanities | History, Political Science, Science, Economics | History, Political Science, Economics. **Check:** "Science" looked like an error |
| OSBME April 2027 | One crowded poster | Split into two: the OSBME offer, and "Other Courses" with the scholarship and special support details |
| OSBME April 2027, board seal | Madrasa board seal image | Removed: no clean copy of the seal exists in the project |

**Check before relying on these, all copied unchanged from the old posters:**
- Three different sessions are advertised: 2026–27, April 2027 and 2027–28.
- The April 2027 and Other Courses posters use Call 9403891555; every other poster and the site use 7855959544.
- Fees of ₹7,000 with no hidden charges, the SC / ST / OBC scholarship, Placement Assistance and Government of Odisha recognition.

### Client poster pack, 10 posters at upload sizes (old → new)

Files for upload through Super Admin → Sliders: horizontal 1920×820 and vertical 1200×1680. The same 10 posters replace the built-in homepage posters, which show when a slider section has no active uploads. Their alt text in `PosterCarousel.jsx` was rewritten to match: the fee now reads 12,000 rupees, three new alt texts cover the new posters, and "Build your future with us" is now "Build your future".

| Where | Old | New |
|---|---|---|
| OSBME April 2027, fee | Fees Complete ₹7,000/- Only | 10th & +2 Course Fee ₹12,000/- Only |
| OSBME April 2027, features | Six key features | Distance Mode and Flexible Learning; the vertical version also keeps Equivalence with NIOS, CHSE, CBSE & HSC |
| University poster (new) | — | Your University Degree / From Maharaja Sriram Chandra Bhanja Deo University / BBA, BCA, Hotel Management, Tourism Management. **Check:** spelling of the university name |
| Undergraduate free poster (new) | — | Study Free, + DCA Free / All Regular Courses / BSc Computer Science, BSc ITM, BSW, BLib / + DCA Absolutely Free, distance mode, university certificate / For SC, ST, OBC / General with PM-KISAN or CM-KISAN |
| Postgraduate free poster (new) | — | Study Free, + PGDCA Free / All Regular Courses / MFC, PMIR, MSW, MA in Yoga / + PGDCA Absolutely Free, distance mode, university certificate / For SC, ST, OBC / General with PM-KISAN or CM-KISAN |
| Both free posters, fine print (new) | — | Free for eligible students. Eligibility and document verification apply. Vertical: Eligibility and document verification apply. **Check:** wording based on the live "100% Free Education" ads |
| 10th & +2 2027–28 | Stream subject lists | Removed to keep the text readable; streams stay as Arts, Science, Commerce |
| Other Courses | Four special support points | Horizontal: removed. Vertical: 1–2 Failed Subjects Accepted and Fast Course Completion. Vertical badge shortened to Limited Seats |
| Admission Open 2026–27 | Full campus addresses | Horizontal: Main Campus: Sargiguda / City Office: Bangomunda. Vertical keeps the addresses, shortened |
| Courses Offered, horizontal | Build your future with us! | Build Your Future / Courses Offered; full course names shortened, for example Business Administration |
| OSBME 2026–27 | Four courses, five Why Choose Us points and full address | Horizontal: four points, address removed. Vertical: four points, address kept; badge shortened to Session 2026–27 |

### Homepage, campuses and dashboards, November update (old → new)

| Where | Old | New |
|---|---|---|
| Posters section, subtitle | The latest openings and announcements. | Latest openings and announcements. |
| Our Institutions tiles | Name, subtitle and description | Name and subtitle. The unchanged description still shows when a tile is opened |
| Explore tiles (new) | — | Bell with a count of uploads from the last 60 days; "New" tag in the document panel |
| Our Campuses, Sargiguda card (new line) | — | Includes Swagat Public School, Sargiguda |
| Our Campuses, Ghantiguda card (new line) | — | Includes Swagat Public School, Ghantiguda |
| Our Campuses, new cards | — | Swagat Public School, Lakhna / Swagat City Office, Bangomunda / Swagat Institute, Kantabanji / Swagat Institute, Titilagarh |
| Our Campuses, phone and email | Repeated on every card | Shown once below the cards |
| Student table (new labels) | — | View all N students / Back to pages / Showing one page of N students. / Showing all N students. / Loading all students: X of N. You can keep working while the rest arrive. |
| Dashboard (new) | — | Recent Activity, with its filter and empty-state labels |

**Check before relying on these:**
- Map pins other than Ghantiguda come from a Google search of the place name, so they are approximate. Exact Google Maps locations from the client can replace `mapQuery` in `frontend/src/components/Location.jsx`.
- The site used the same coordinates for Sargiguda and Ghantiguda. They show the Sinapali–Dharamgarh Road, so they now belong to Ghantiguda and Sargiguda is found by name.
- The Bangomunda, Kantabanji and Titilagarh names come from the old posters ("City Office", "Institutes"). Kantabanji and Titilagarh have no street address on the site.

### Regular and distance, campuses and leadership removal (old → new)

| Where | Old | New |
|---|---|---|
| Hero, eyebrow | Distance education for Odisha | Regular & distance education |
| Hero, intro | Affordable distance courses for students across Odisha, with real support from the day you enrol to the day you complete your course. | Affordable regular and distance courses across Odisha, with real support from the day you enrol to the day you complete. |
| Our Campuses | Sargiguda, Ghantiguda, Lakhna, Bangomunda, Kantabanji, Titilagarh | Kantabanji, Bangomunda, Titilagarh, Sinapali / Bhawanipatna, Ghantiguda, Sargiguda (Main Campus) |
| Why Choose Our Location, Strategic Locations | Located in Sargiguda, Kantabanji and Ghantiguda, Sinapali with easy access to major transportation routes | Located in Sargiguda, Kantabanji, Bangomunda, Titilagarh, Sinapali, Bhawanipatna and Ghantiguda with easy access to major transportation routes |
| Plan Your Visit, other campuses (new) | — | Route to [campus] on Google Maps |
| Contact card | Connect With Us sat below the card | Connect With Us moved inside the card |
| About page | Leadership Team and Our Team sections | Removed, with their names, positions, descriptions and photos |

**Check before relying on these:**
- Plan Your Visit travel times exist for Sargiguda only. Other campuses link to Google Maps instead of showing an invented time.
- Sinapali, Bhawanipatna, Kantabanji and Titilagarh have no street address on the site, so they show the town and district only.
- Lakhna is off the map, but its school page and links remain until the client decides.

## Behaviour and link changes (please review)

1. **Dead buttons now go somewhere.** These had no action before:
   - "Apply Now" in the About page CTA and in the institution program/course modals → `/register` (the student registration and application flow).
   - About "Learn More" → `/#institutions`.
   - Gallery "Schedule a Visit" and "Contact Us" → `/contact`.
   - "View All Resources" is hidden, as you asked.
2. **Explore tiles** also open their document panel on click, tap or Enter, not only on hover.
3. **Header links to homepage sections** (Institutions, Approvals) work from other pages: they go to `/#section` and the homepage scrolls there.
4. **Modals** now close with Esc, trap and restore keyboard focus, and lock page scroll. Their close and backdrop handlers are the original ones.
5. **Login, "Forgot your password?"**: it now has `type="button"`. Before, it also submitted the login form when clicked.
6. **Register email field:** `autocomplete` changed from `"username email"` (invalid) to `"email"`.
7. **Forgot-password email field:** id `email` → `forgot-email`, to avoid a duplicate id with the Login form under the modal.
8. **Dark mode** only applies on `/dashboard/*`. The saved preference is kept.
9. **Poster carousel:**
   - Posters show whole instead of cropped.
   - Previous/next arrows were added.
   - Autoplay pauses while hovering or focused.
   - Data loading is copied verbatim from the old banner: same endpoint, the same 1000px switch between horizontal and vertical posters, the same 30-second refresh and the same fallback images.
10. **"Registrations Closed" logo** pointed at `/swagat-logo.png`, which doesn't exist. It now uses the brand logo.
11. **GSAP removed from Explore.** The cards no longer vanish when you scroll back up, and the effect that killed every ScrollTrigger on the page is gone.
12. **Dashboard fonts** (Baloo 2 / Lato) now load without blocking the page. They're still the same fonts with `display=swap`.
13. **Display fixes:** Gallery category icons and the career-roadmap stream and path icons used to render as empty `<i>` tags, because icon components were passed in as class names. They now show. Font Awesome icons elsewhere were replaced with the matching Lucide glyphs.

## Kept although the Figma doesn't show it

- Approvals & Recognitions section.
- "Plan Your Visit".
- Campus address, phone and email on desktop.
- The contact form's upload field.
- The logo, tagline and "Get In Touch Directly" in the contact panel.
- The newsletter ("Stay Updated").
- "Career Guidance" in Support.
- The Privacy and Terms links (now pointing at their pages).
- The floating contact button.
- All of the About, Gallery, school, legal and auth content.

## Deviations from the Figma, and why

| Figma | Built | Why |
|---|---|---|
| 3D grad-cap placeholder logo | Real Swagat logo (white on black, colour on white) | Your decision |
| NASA/planet imagery | Education and Odisha imagery via `IMAGE_BRIEF.md`; dark gradient placeholders until the files arrive | Your decision |
| Hero: "Unlock limitless learning…" + one CTA | Your AIDA hero copy + chips + two CTAs | Your decision |
| Nav item "Institution" | "Institutions" (with dropdown) | Existing label kept |
| Tile labels "Time Table", "Career Roadmap", "Notification", "Result" | "Time Tables", "Career Roadmaps", "Notifications", "Results" + their descriptions | Existing labels and descriptions kept |
| "Why choose our location?" | "Why Choose Our Location" | Existing heading kept |
| Third "Why" card repeats card 2's text | Real "Safe Environment" text | Figma text was a placeholder |
| Mobile body text 8px | 14px minimum | Approved; readability and WCAG |
| Mobile side gutters 35px | 16px | Brief's 16px gutter; more room for cards |
| Static map images | Live Google Maps embed (as before) with a grey placeholder behind | Keep existing behaviour |
| "Get Direction" | "Get Directions" | Existing label |
| Contact: "Send", placeholder-only fields | "Send Message"; labels kept but visually hidden; upload field kept | Existing label; accessibility; content kept |
| Footer: 3 columns, placeholder agency copyright | 4 columns (Stay Updated added), legal links row, Swagat copyright + Code Hyphen credit | Existing content; your decision |
| Muted grey `#808080`, placeholder `#8F8F8F` | `#6B6B6B` / `#767676` | WCAG AA contrast |
| No visible focus style | Blue 2px focus ring | Keyboard accessibility |
| Footer links 29px apart | 44px tall on touch devices; Figma spacing on desktop | Tap-target rule |

## Follow-ups

**Security (backend, not changed):**
1. The production API returns full stack traces on errors. `/api/website-content` is public and includes a `paymentSettings` object. Both are worth a backend review.

**Content:**

2. **About claims:** it states "1000+ Students" and "95% student satisfaction rate". These are existing content; please confirm they're accurate (brand rule: never claim what can't be backed).
3. **Images:** add the remaining files from `IMAGE_BRIEF.md`. Until then, the slots show gradients, with no errors. `hero-desktop`, `hero-mobile` and `hero-pill` are filled from a stock photo: "man holding his graduation cap" by Muhammad Rizwan on Unsplash (https://unsplash.com/photos/VnydpKiCDaY, Unsplash License: free for commercial use, no attribution required). It is cropped and navy-graded. Swap it for a real Swagat graduate photo when one is available.
4. **Footer:** add Scholarships / FAQs / Cookie Policy back once those pages exist.

**Code health:**

5. **Performance:** pre-render the public pages (e.g. a static pre-render step for `/`, `/about`, `/gallery`, `/contact`, the school pages). This is the remaining big LCP win; it's an architecture change, so I didn't do it here.
6. **Dashboard-shared components (dashboards were out of scope):** `PasswordInput`'s show/hide toggle is 32px (below the 44px touch target), and the Terms component uses `h5` headings under the page `h1`. The admin `StudentManagement` screen still uses the `VITE_API_URL || localhost:5000` pattern.
7. **Now-unused code and packages:** `gsap`, `@gsap/react`, `components/Card.jsx`, `Button.jsx`, `ArrowUp.jsx`, `AboutUs.jsx`, `Admissions.jsx`, `ChairmanMessage.jsx`, `Management.jsx`, `Milestone.jsx` and `contexts/DarkModeContext.jsx`. A few unused `iconBg`/`color` data fields still hold old purple hex values.
8. **Service worker:** `public/sw.js` pre-caches `/` and `/index.html`. Make sure it isn't registered in production, or visitors may keep seeing the old homepage.
9. **Lint:** 374 pre-existing problems remain (none added).

## Commits (`redesign/ui-v2`, oldest first)

1. **Planning and foundations:**
   - docs(redesign): add audit, design system, progress log and screenshot script
   - feat(ui): add design tokens, fonts and global styles
   - feat(ui): add design-system primitives
   - feat(ui): new layout shell, remove entry screen
2. **Homepage:**
   - feat(ui): redesign homepage
   - feat(ui): link institution Apply Now buttons to registration
3. **Other pages:**
   - feat(ui): redesign About page
   - feat(ui): redesign Gallery page
   - feat(ui): redesign Contact and Send Message pages
   - feat(ui): redesign legal pages
   - feat(ui): redesign school pages
   - feat(ui): redesign login, registration and application tracking
   - feat(ui): restyle floating contact button
4. **Quality and report:**
   - fix(ui): quality pass - accessibility, tap targets, token sweep, non-blocking fonts, image slots
   - docs(redesign): final report, image brief, verification records
5. **Fixes after review:**
   - fix(ui): footer credit links to Code Hyphen
   - fix(auth): replace default-password reset with emailed single-use reset links
   - fix(ui): reset-password page, live API for public content, image manifest, leadership photos
   - fix(ui): real footer links, privacy contacts, hide unlinked coaching centre, lazy-load dashboards
   - docs(redesign): update API request record
   - perf(ui): serve fallback posters as sized WebP (7.6 MB to 0.5 MB)
   - docs(redesign): report update after review fixes

`CLAUDE.md` (Brand & Copy rules) was updated locally but isn't committed: your global git-ignore excludes it.

## Copy added on 2026-11-15

- Homepage updates strip (new): label "New"; type tags "Time Table", "Notification", "Result". Item titles come from the uploaded documents.
- Page title: "Swagat Group of Institutions" → "Swagat Group of Institutions | Regular & Distance Courses in Kantabanji, Balangir, Odisha"
- Meta description: "Swagat Odisha the best Institute for education, Education, Innovation, Revolution" → "Swagat Group of Institutions offers affordable regular and distance courses in Odisha, with campuses at Sargiguda (Kantabanji), Bangomunda, Titilagarh, Sinapali, Ghantiguda and Bhawanipatna. Call +91 78559 59544."
- `llms.txt` / `llms-full.txt` (new): organisation summary, campus addresses, contact details and three factual questions and answers.

## Copy changed on 2026-11-17

- Explore tile: "Career Roadmaps" / "Explore career paths and opportunities" → "Latest Updates" / "News and announcements from Swagat" (panel: "Latest Updates" / "News and announcements from Swagat")
- Explore tile: "Notifications" / "Stay updated with latest news" → "Exam Notifications" / "Exam dates, forms and notices"
- Notifications panel: "Important Notifications" / "Latest updates and announcements" → "Exam Notifications" / "Exam dates, forms and notices from the universities"
- Updates strip tags: "Notification" → "Exam Notification"; new tag "Update"
- Career roadmap section (new, homepage, after Our Institutions): title "Career Roadmap After 10th"; subtitle "Not sure which stream to choose? See where science, commerce, arts and vocational courses can take you, then talk to our counsellors for free guidance."; buttons "Explore the Full Roadmap" and "Call for Career Counselling". Stream cards reuse the existing roadmap data.
- FAQ section (new, homepage, before Contact): title "Questions Students Ask Us"; subtitle "Quick answers about our campuses, courses and admissions across western Odisha."; five questions and answers built only from existing site facts (also in FAQPage JSON-LD and llms.txt).
- Opening loader (new): "Swagat" / "Group of Institutions" / "Education • Innovation • Revolution" (the existing logo text).
- Admin, Quick Access Documents: "Manage Time Tables, Career Roadmaps, and Results documents" → "Upload Time Tables, Exam Notifications, Latest Updates and Results for the homepage Explore tiles"
- `llms.txt` home line: "time tables, notifications, results, career roadmaps" → "Explore Swagat (exam notifications, latest updates, time tables, results), institutions, career roadmap after 10th, campuses and common questions"
- Opening loader: shown only when the homepage is the first page of a visit (once per browser session), and only until the page has loaded (at least 1.5 s, at most 8 s).
- Loading overlays (new, no visible text): blurred page with the turning-book animation; screen-reader label "Loading…". Replaces the "Signing In..." / "Creating Account..." and generic "Loading..." SweetAlert popups.
- Dashboards: colours remapped from the purple/teal/marigold palette to the site's navy, accent blue and garnet; fonts switched from Baloo 2 / Lato to the site's Montserrat / Inter. No wording changed.

## Copy added on 2026-11-17 (SEO pass)

- New page `/courses`: badge "{count} courses · 7 campuses in western Odisha"; title "Regular & Distance Courses in Odisha"; intro "From open schooling to degrees, management, nursing and computer courses: affordable fees, and Swagat beside you from admission to the day you complete."; course cards reuse the existing institution/course data unchanged (names, durations, details, total fees); CTA "Not sure which course is right for you?" / "Talk to our team about courses, fees and whether regular or distance mode suits you. Fees on this page are a guide; we confirm the current session's fees when you call." / buttons "Call +91 78559 59544", "Register for Admission"; FAQ "Course Questions, Answered" / "What students across Odisha ask before choosing a regular or distance course." with seven questions (src/data/faqs.js).
- Homepage FAQ: added "Which is the best institute for distance courses in Odisha?" and "Which courses does Swagat offer?"; "How do I apply…" answer now also mentions visiting any of the seven campuses.
- Our Institutions: new button "View All Courses & Fees". Footer: "Programs" → "All Courses & Fees" (links to /courses).
- Page titles and descriptions per page (src/seo/routes.js). Homepage title: "Swagat Group of Institutions | Regular & Distance Courses in Kantabanji, Balangir, Odisha" → "Swagat Group of Institutions | Regular & Distance Courses in Odisha – Kantabanji, Balangir".
- School pages: removed the out-of-date "Admissions 2024" / "Admissions open for 2024-25" from titles, descriptions and keywords.

## Copy added and changed on 2026-11-18 (gallery upload, gallery page, school pages)

Gallery page (`/gallery`):
- Hero: "Our Gallery" / "Explore the vibrant life at Swagat Group of Institutions through our comprehensive photo gallery. From campus views to student activities, discover what makes our institution special." → badge "Photo gallery · Swagat Group of Institutions"; title "See life at Swagat, up close."; intro "Classrooms, celebrations, sports days and everyday moments from our schools and campuses across western Odisha."; live counts "{n} photos" and "{n} campuses and schools" (from the uploaded photos).
- Removed the stats strip "{n}+ Total Photos / 6 Categories / 365 Days of Memories / 100% Quality Content" (made-up numbers).
- Category tabs (All Photos, Campus Life, Events, Students, Faculty, Infrastructure, most of which could never match an upload) → chips for the categories that actually have photos, with counts, plus a campus filter.
- Empty state "No Images Found" / "Try selecting a different category or check back later." → "Fresh photos are on their way" / "We are adding pictures from our schools and campuses. Until then, come and visit; we would love to show you around." / button "Plan a visit". Filtered empty: "No photos here yet" / "Try another category or campus." / "Show all photos". Error: "We couldn't load the photos just now" / "Please check your connection and try again." / "Try again". Paging button: "Show more photos ({n} left)".
- CTA: "Experience Our Campus Life" / "See is believing! Browse through our gallery to get a real feel of the vibrant atmosphere and world-class facilities at Swagat Group of Institutions." / "Schedule a Visit", "Contact Us" → "Like what you see? Come and visit." / "Visit any of our seven campuses in western Odisha. Meet the team, see the classrooms, and ask about admission, fees and the support you get until you complete." / "Plan a campus visit", "Call +91 78559 59544".

School pages (Sargiguda, Ghantiguda, Lakhna); all school data (descriptions, features, programs, facilities, achievements, contact details) unchanged:
- H1 "Swagat Public School" → "Swagat Public School, {town}". New line under it: "A happy, caring place to learn and grow". Buttons "Explore Programs" / "Contact Us" → "Explore classes" / "Call the school".
- New facts strip: "CBSE curriculum", the program names, the location, "Part of Swagat Group of Institutions".
- "Why Choose Swagat Public School?" → kicker "Why families choose us" + "Why choose Swagat Public School, {town}?". "Our Programs" gains the kicker "Classes" (subtitle unchanged). "World-Class Facilities" → kicker "Facilities" + "Facilities your child uses every day". "Our Achievements" gains the kicker "Proud moments".
- New photo section (only when the school has gallery photos): kicker "Photo gallery", "Moments from {town}", button "See the full gallery".
- New FAQ "Questions parents ask about Swagat Public School, {town}" / "Quick answers about the school, its classes and admission.": where is it, which classes, is there a good school near {area}, how to get admission, who runs it. Answers are built only from the page's own address, phone, email, programs and facilities (also in FAQPage JSON-LD).
- "Get In Touch" / "Ready to join our educational community? Contact us today!" → "Come and meet us in {town}" / "Bring your child, see the classrooms and talk to the teachers. We will answer every question about classes, fees and admission." Buttons: "Call {phone}", "Get directions", "Email us", "Visit Main Website"; Lakhna also "The school's own website" (swagatpublicschoollakhna.in).
- Rotating seal (decorative, hidden from screen readers): "SWAGAT PUBLIC SCHOOL • {TOWN} •".

Admin, Website Management:
- Subtitle "Manage slider images and notifications for your website" → "Manage slider images, gallery photos and notifications for your website". New "Gallery" tab (upload, caption, category, campus, star, hide, edit, delete) with a "How the gallery works" help box.

`llms.txt`: Gallery and the Sargiguda and Ghantiguda school lines now describe what is on those pages; new question "Does Swagat run schools for children?" (answer from the school pages: CBSE, Class 1 to 10).

## Copy added on 2026-11-19 (in-app chat, Face ID, staff attendance)

All new; nothing existing was reworded. Shown only inside the dashboards and on the login pages.

Chat (all dashboards, chat button in the top bar):
- Drawer: "Messages"; status "Connected" / "Connecting… messages still send"; tabs "Chats", "New chat", and for the super admin "Student chats", "Blocked".
- Empty state: "Talk to your Swagat team here" / "Questions about admission, documents or fees? Message the right person directly, no WhatsApp needed." / button "Start a chat".
- Students: "Messages disappear from your chat after 24 hours."
- Thread: "Say hello to {name}.", "No recent messages.", "Load older messages", "{name} is typing…", "View only", "Type a message", "Sending…", "Not sent".
- Blocked or suspended: "You can't message this person." / "Your chat access has been suspended by the admin."
- Flood limit: "You are sending messages too quickly. Please wait a minute."
- Admin: "Block {name}?" with "Stop them messaging me" / "Suspend them from all chat" and "Reason (optional)"; Student chats intro "Full history of every chat with a student, including messages students no longer see."; Blocked empty state "No one is blocked. To block someone, open your chat with them and tap Block."; "Unblock".

Face ID (profile menu for staff, agents and the super admin):
- "Register your face once so you can mark attendance and, if the admin switches it on, add a face check to your sign-in."
- "Your face is turned into 128 numbers on this device. The photo itself is not uploaded during registration." / "Only those numbers are stored with your account, and the admin can delete them at any time."
- Consent: "I agree to Swagat Group of Institutions storing my face data for sign-in and attendance." / button "Start camera".
- Registered: "Face ID is registered (since {date})." / "To register again, ask the super admin to reset your Face ID."
- Camera window: "Starting camera…", "Position your face in the frame", "Move a little closer", "Hold steady…", "Checking…", "Face verified!", "Try again", "Face recognition runs on this device. Use good light and remove sunglasses or a mask."

Login (accounts the admin has set to face login):
- "Verify your face" / "Your password is correct. Look at the camera to finish signing in." / "Face verified! Signing you in…".

Staff dashboard, new "Attendance" tab:
- "Today's attendance", "Check in with Face ID", "Check out with Face ID", "You're done for today. See you tomorrow!", "A small photo is saved with each check-in and check-out so the admin can confirm attendance.", "My attendance log", "No attendance recorded for this month."

Super admin dashboard, new "Attendance & Face ID" tab:
- Sections "Attendance" and "Face ID & login"; daily summary "{date}: {n} present · {n} half-day · {n} absent or not checked in, out of {n} staff"; "No record", "(manual)", "Edit"; manual edit dialog with status, check-in, check-out and "Note, e.g. on leave, field visit".
- "Staff and agents register their own Face ID from the profile menu. Once registered you can make face login required: they then sign in with their password and then their face."; "Reset Face ID for {name}?" / "Their stored face data is deleted and face login is switched off until they register again."

## Copy added on 2026-11-22 (chat: groups, edit, unsend, stories, last seen, alerts)

All new; nothing existing was reworded except the block line noted below. Shown only inside the dashboard chat.

- Tabs: "Stories", "New group" (super admin, staff and agents only).
- Blocked line, changed: "You can't message this person." → "You can't message this person or group." (server message). In a group thread the footer reads "You can't message this group."; super admin viewing a group: "You are viewing this group. Only its members can reply."
- Messages: chevron "Message options" with "Edit" / "Unsend"; "Editing: {text}"; "Edited"; "This message was deleted" / "You deleted this message"; dialog "Unsend this message?" / "It will be removed for everyone in this chat." / "Unsend". Errors: "This message is too old to be edited", "This message is too old to be unsent", "This message was already deleted".
- Last seen: "last seen today at {time}", "last seen yesterday at {time}", "last seen {date} at {time}".
- New group: placeholder "Group name, e.g. Bhubaneswar admissions team"; "Pick the people to add" / "{n} selected"; button "Create group" / "Creating…". Errors: "Give the group a name", "Add at least one person to the group", "You can't create groups.", "A group can have up to 100 people".
- Group info: "Group info", "Group · {n} people", "Add people", "Group admin", "Remove", "Leave group"; dialogs "Leave "{group}"?" / "You won't get messages from this group any more." and "Remove {name}?" / "{name} will no longer see or send messages in this group.". Group event lines: "{name} created the group "{group}"", "{name} added {names}", "{name} removed {name}", "{name} left", "{name} renamed the group to "{group}"".
- Stories: "My story", "Share an update. It disappears after 24 hours.", "{n} updates · tap your photo to see who viewed", "Recent updates", "Viewed updates", "No updates from your contacts right now.", "Text story" / "Photo story", "Type a status", "Add a caption (optional)", "Choose a photo", "Choose a different photo", "Post" / "Posting…", "Your contacts on Swagat chat can see this for 24 hours.", "{n} views", "Viewed by {n}", "No views yet.", "Delete this story?", "You have too many stories up. Delete one first.".
- Alerts: banner "Get an alert on this device when a new message arrives, even when Swagat is closed." with "Turn on" (changed the same day from "Get an alert when a new message arrives, even in another tab." when push notifications were added); push notification title "{sender}" or "{sender} · {group}" with the message preview, fallback "New message"; pop-up shows "{sender}" or "{sender} · {group}" with the message preview.

## Copy added on 2026-11-26 (senior staff powers)

All new and shown only inside the dashboards; no existing copy was reworded.

- Staff edit dialog (super admin only): section "Senior staff powers"; help text "Tick the extra admin powers this staff member should have. Ticking any makes them Senior Staff; untick all to make them regular staff again."; links "Select all" / "Clear".
- Power labels and descriptions (from `frontend/src/utils/seniorPowers.js`): "Delete applications", "Bulk migrate", "Edit at any status", "Override status", "Mark course complete", "Delete verified payments", "Sessions", "Manage staff", "Add agents", "Delete agents", "Website management", "Activity logs", "Attendance admin", "Chat moderation", "Payment alerts", each with a one-line description.
- Staff list badge "Senior Staff · {n}"; user menu role line "senior staff".
- Staff sidebar tabs shown only with the power: "Staff", "Attendance & Face ID", "Website Management", "Recent Activity" (same names as on the super admin dashboard).
- Server messages: "You do not have permission for this action" (and per-action variants), "Only Super Admin can reset this password", "Only Super Admin can delete senior staff", "Only Super Admin can reset this Face ID", "You cannot change your own Face ID setting", "You cannot change your own attendance", "Senior staff powers updated" / "Senior staff powers removed".
- Application PDF: no copy change. Free admissions downloaded from the admin student list now print the existing "Scholarship (Student is studying on scholarship money)" label instead of always printing "Paid".

## Copy added on 2026-11-27 (daily attendance for staff and agents)

All new and shown only inside the dashboards; no existing copy was reworded except where noted.

- Attendance reminder pop-up (staff and agents, on opening the dashboard and every 30 minutes until marked): title "Mark today's attendance"; text "Good to see you! You haven't marked your attendance for {date} yet. It takes a few seconds with Face ID."; when Face ID is missing "First, register your Face ID once. After that you can mark attendance every day."; buttons "Mark attendance now" / "Register Face ID" and "Remind me in 30 minutes"; close label "Remind me later".
- Agent sidebar tab "Attendance" (same tab and copy staff already have).
- Admin attendance tab: section buttons "Monthly summary", "Daily log" (was "Attendance"), "Face ID & login". Monthly summary: filters "Month", "Show" ("Staff and agents" / "Staff only" / "Agents only"), "Search" (placeholder "Name or email"); note "{n} days counted so far this month. Each day runs from midnight to midnight (India time). "Not marked" includes Sundays and holidays."; columns "Name", "Role", "Present", "Half-day", "Absent", "Not marked", "Attended" ("{x} / {n} days"); link "View days"; empty state "No staff or agents match.".
- Daily log: filter "Staff" → "Person", "All staff" → "All staff and agents" (grouped "Staff" / "Agents"); column "Staff" → "Name"; summary line "out of {n} staff" → "out of {n} staff and agents"; unknown person "Staff member" → "Former staff or agent"; photo alt "{name}, Swagat staff attendance photo" → "{name}, Swagat Odisha attendance photo".
- Server messages: "Choose a staff member" → "Choose a staff member or agent"; "Staff member not found" → "Staff member or agent not found".

## Copy added on 2026-11-30 (4-page application form, previous qualifications, undertaking, staff-only attendance with location)

All new and shown only inside the dashboards and the application PDF, except where noted. Terms and conditions and the declaration on the PDF are unchanged (now on page 4).

- Application form, Personal Information: "Nationality *" (Indian / Other, "Enter nationality"), "Marital Status *" (Unmarried / Married), "Person with Disability? *" (No / Yes) with "Type of Disability *" (Locomotor, Visual, Hearing, Speech and Language, Intellectual / Learning, Multiple, Other) and "Disability %"; hint "Upload the disability certificate (UDID card) in Document Upload below.". "Ex-Serviceman (or ward of one)? *" with "Who is the ex-serviceman? *" ("The applicant" / "Parent / spouse (applicant is a ward or dependent)"); hint "Upload the discharge certificate, PPO or ex-serviceman ID card (for a ward: the Zilla Sainik Board dependent certificate) in Document Upload below.".
- Contact Details: headings "Permanent Address" and "Present Address", checkbox "Same as permanent address"; error "Required (or tick 'Same as permanent address')".
- Course Selection: "Board / University of this course *" (placeholder "e.g. CHSE Odisha").
- New section "5 Previous Qualifications": "This course needs: {levels}. Enter the subject-wise marks from your marksheet." / "Choose the course first. We then show the qualifications it needs." / "No previous qualification is required for this course. You can still add one."; badges "Required" / "Optional"; fields "Class passed *", "Qualification *", "Stream" / "Degree / stream", "Board / University *", "School / College", "Roll number", "Year of passing *", "Subjects and marks", "Optional subjects: tap the ones you took", "Another subject, if not listed", "Total full marks", "Total marks obtained", "Percentage", "Division / Grade / CGPA"; note "Upload the marksheet or certificate for this qualification in Document Upload below."; "Add another qualification". Level names: "Other (before Class 10)", "Class 10", "Class 12 (+2)", "Bachelor's degree", "Master's degree", "Other (after Master's)".
- Section numbers moved: Document Upload 5 → 6, Terms and Conditions 6 → 8, Generate PDF 7 → 9.
- New section "7 Photo & Undertaking": intro "A photo and signature that confirm the admission is taken willingly. They are printed on page 2 of the application."; "Your undertaking" / "Student's undertaking" / "Agent's undertaking"; "Take photo" / "Retake photo", "No photo yet"; signature pad "Sign inside the box with your finger or mouse.", "Clear", "Use this signature", "Sign again", "Keep the old signature"; checkboxes "I have read this undertaking and I agree to it." / "The student has read this undertaking and agrees to it.". Undertaking wording (same on screen and on PDF page 2) is in `frontend/src/utils/undertakingText.js`.
- Student photo pop-up (first visit to the form): title "Your photo for the admission form"; "We take a photo of the student for the admission form. It is printed on the undertaking page of the application to confirm that the student is taking this admission willingly. The photo is used only for this application." / "When you continue, your camera opens and the photo is taken as soon as your face is clear."; buttons "I agree, take my photo" / "Later".
- Document Upload: new slots "Previous Class Marksheet / Certificate", "Master's Marksheet", "Master's Certificate", "Higher Qualification Certificate", "Disability Certificate", "Ex-Serviceman Certificate"; note "Upload either the marksheet or the certificate (or both).".
- Application PDF: page titles "ADMISSION FORM", "UNDERTAKING AND CONSENT", "PREVIOUS QUALIFICATIONS AND DOCUMENTS", "TERMS AND CONDITIONS". Page 1 headings "COURSE DETAILS", "PERSONAL DETAILS", "CONTACT AND GUARDIAN DETAILS", "PERMANENT ADDRESS", "PRESENT ADDRESS" (replaces "Correspondence Address:"). Page 2: "Signature of Student", "Signature of Agent", "This admission was not done through an agent.". Page 3: "View Marksheet / Certificate", "Marksheet not uploaded", "UPLOADED DOCUMENTS".
- Server messages: "Add the marks of these previous qualifications: {levels}", "Take the student's photo and add the student's signature in the Undertaking section before submitting", "Take your photo and add your signature in the Undertaking section before submitting", "Missing required document: {level} marksheet / certificate".
- Website Management tab "Academic Subjects": "The boards, streams and subjects students pick from when they enter their previous marks on the application form.", "Boards and universities", "Streams and subjects", "Shown on the form", "Add stream", "Add subject", "Remove stream", "Save changes" / "Saved", "Subjects saved".
- Course form: "Admission level *" with options "School (Class 1 to 9)", "Class 10", "Class 12 (+2), ITI or diploma after Class 10", "Bachelor's degree", "Master's degree or B.Ed.", "Ph.D. or other study after Master's"; course list shows "Level: …".
- Attendance (staff only now): "Finding your location…"; "Location needed" pop-up; staff tab note "A small photo is saved with each check-in and check-out…" → "A small photo and your location are saved with each check-in and check-out so the admin can confirm attendance. Location must be turned on."; reminder text adds "Keep your location turned on."; server message "Turn on location and allow this site to use it. Attendance needs your location.". Admin attendance: new column "Location" ("In: map (±{n} m)"), "All staff and agents" → "All staff", "out of {n} staff and agents" → "out of {n} staff", "No staff or agents match." → "No staff match.", the "Show" filter was removed; "Choose a staff member or agent" → "Choose a staff member", "Staff member or agent not found" → "Staff member not found". Agent sidebar tab "Attendance" removed.
- Face ID set-up for agents: "…so you can mark attendance and, if the admin switches it on, add a face check to your sign-in." → "…so that, if the admin switches it on, you can add a face check to your sign-in."; consent "…for sign-in and attendance." → "…for sign-in." (staff text unchanged).

## Copy added on 2026-12-01 (agent create/delete fixes, session rollover dialog, staff dashboard heading)

All shown only inside the dashboards. Factual data was not touched.

- Staff dashboard: the page title "Staff Dashboard" was shown twice on the Dashboard tab; the extra one from the layout was removed. Other staff tabs no longer show "Staff Dashboard" above the tab content (same as the super admin dashboard).
- Create New Agent, "Assign to Staff (Optional)" dropdown: blank option "Select Staff Member" → "Assign to me" (staff) / "Not assigned" (super admin).
- Create New Agent, new form error: "Full name can only contain letters and spaces".
- Create agent, server messages: "Agent with this email already exists" → "This email is already registered to another agent" / "This email is already registered to a {role} account"; new "This phone number is already registered to another agent" / "This phone number is already registered to a {role} account", "This {email / phone number / referral code} is already registered to another account". Invalid input now shows the field's own message (e.g. "Full name can only contain alphabets and spaces") instead of "Server error while creating agent".
- Delete agent, new second confirmation: title "Agent has students"; text "{name} has {n} student application(s). They will stay, but will no longer show an agent. Delete the agent anyway?".
- Delete staff, new second confirmation: title "Staff has agents"; text "{name} has {n} agent(s) assigned. They will become Unassigned. Delete the staff member anyway?".
- Agent and staff lists: Status column "Unknown" → "Active" / "Inactive"; a failed load now shows the error "Failed to load users" instead of sample data.
- Session rollover: new loading text "Checking students...". New dialog when nobody is due: title "No rollover needed yet"; text "All {n} active students are already in session {2026-27}. The next rollover runs automatically on {1 March 2027}.", plus, when they apply, "{n} student(s) are behind but their course has no duration set." and "{n} student(s) have a registration date older than their course length; check them manually."; button "OK".
- Session rollover confirm dialog: "Active students from earlier sessions move up one year; …" → "{n} active student(s) from earlier sessions will move up one year; …" (rest unchanged). New warning box when it applies: "{n} active student(s) are on courses with no duration set, so the rollover cannot move them up. Set the duration (years) in Institute & Course Management:" followed by up to six "• {course} ({students})" lines and "…and {n} more".
- Session rollover result: new "No students needed to move up. The next rollover runs on {date}."; server message "No students are due to move up yet" (the existing "Session rollover to {session} finished" is kept for real runs).

## Copy added on 2026-12-03 (attendance location guide, course-based qualification hint)

All shown only inside the dashboards and the application form. Factual data was not touched.

- Attendance, location error pop-up: title "Location needed" → "Turn on location to mark attendance"; button "OK" → "Try again" plus a new "Close" button.
- Attendance, location error messages: "Location permission was denied. Allow location for this site in your browser settings, then try again." → "Location is blocked for this site. Allow it in your browser, then try again." or (when the site is allowed but the device is off) "Location is turned off on this computer or phone. Turn it on, then try again."; "Finding your location took too long. Move near a window or turn on GPS, then try again." → "Finding your location took too long. Turn on Wi-Fi and location, then try again."; "Could not find your location. Turn on location (GPS) on this device, then try again." → "Could not find your location. Turn on location and Wi-Fi on this device, then try again."; "…Please use Chrome or Safari." → "…Please use Chrome or Edge."
- Attendance, new step-by-step guide inside that pop-up: "Allow location for this site" (lock / settings icon or the app's ⋮ menu → App info → Location: Allow → Try again), and one device section picked automatically: "Turn on location in Windows" (Location privacy settings → Location services → Let apps / desktop apps access your location → keep Wi-Fi on), "Turn on location on Mac", "Turn on location on Android", "Turn on location on iPhone".
- Application form, Admission Type hint: "Required: Passport Photo, Aadhar Card, 10th Marksheet…" → "Required: Passport Photo, Aadhar Card, {marksheets this course needs}…", e.g. "Previous Class Marksheet" for a Class 10 course, "Class 10 Marksheet" for Class 12, "Class 10 Marksheet, Class 12 (+2) Marksheet" for a bachelor's course, nothing extra for Class 1 to 9 (the free-admission hints changed the same way).

## Copy added on 2026-12-05 (always-on chat card on every dashboard home)

All shown only inside the dashboards. Factual data was not touched. The card sits beside the two pie charts on the Super Admin, Staff and Agent home screens (below them on narrower screens), and beside the application form on the student home screen (below it on narrower screens).

- Card title: "Messages", with the unread count and a live/connecting dot ("Live" / "Connecting…").
- Icon buttons: "New chat" (label "Start a new chat") and "Open messages" (label "Open all messages").
- While loading: "Loading your chats…".
- Empty state (new): headline "Your chats show up here"; text "Message your Swagat team directly and see every reply right on your dashboard."; button "Start a chat".
- Last-message previews in a one-to-one chat now start with "You: " when the last message was yours (same as group chats already did). "This message was deleted", "Photo", "File", "typing…" and the suspended-access note reuse the existing chat wording.
