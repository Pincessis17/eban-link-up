/**
 * EBAN's legal texts. The wording comes from the "EBAN Terms of Service and Privacy Policy" doc.
 *
 * To publish a change:
 *   1. edit the text below,
 *   2. change TERMS_VERSION and/or PRIVACY_VERSION to today's date (add -2, -3 for a second change the same day),
 *   3. push. Everyone is asked to agree to the new version the next time they open EBAN.
 *
 * Fill in LEGAL_DETAILS before going live: anything still in [square brackets] shows on the pages as it is.
 */

export const TERMS_VERSION = "2027-01-02-2"; // payments in Mauritian rupees, refunds at the same rate
export const PRIVACY_VERSION = "2027-01-01"; // EBAN agents, meeting places, route waitlist

// EBAN isn't registered as a business yet, so it is run by its founder personally.
// When it's registered: put the business name and registered address here and change both versions above.
export const LEGAL_DETAILS = {
  entity: "Princess Nhyira Addai, trading as EBAN (business registration in progress)",
  address: "Pamplemousses, Mauritius",
  supportEmail: "support@ebancompany.com",
  privacyEmail: "privacy@ebancompany.com",
};

const fill = (s: string) =>
  s
    .replace(/\{entity\}/g, LEGAL_DETAILS.entity)
    .replace(/\{address\}/g, LEGAL_DETAILS.address)
    .replace(/\{support\}/g, `[${LEGAL_DETAILS.supportEmail}](mailto:${LEGAL_DETAILS.supportEmail})`)
    .replace(/\{privacy\}/g, `[${LEGAL_DETAILS.privacyEmail}](mailto:${LEGAL_DETAILS.privacyEmail})`);

const longDate = (iso: string) =>
  new Date(iso.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export const TERMS_MD = fill(`*Last updated: ${longDate(TERMS_VERSION)}*

These terms are the agreement between you and **{entity}** ("EBAN", "we"), based in {address}. By creating an account or using ebancompany.com you agree to them. If you don't agree, don't use EBAN.

### 1. What EBAN is

EBAN is a marketplace. It connects people who want to send items (**senders**) with people already traveling the same route who have spare luggage space (**travelers**). EBAN is not a courier, airline, freight forwarder or customs agent, and we don't fly with items. EBAN provides the platform, identity checks, messaging and payment holding.

A parcel goes in one of two ways, chosen by the sender when booking:

- **With an EBAN agent.** Our agent opens the parcel, checks it against the sender's photos and description, seals it and takes it to the traveler at the departure airport. The traveler hands it to our agent on arrival, and the recipient collects it from us at the airport.
- **No agent.** The sender and the traveler meet and hand the parcel over themselves. The traveler checks it, and EBAN never sees or handles it. The sender and the traveler decide this between them: the sender asks for it, and it only goes ahead if the traveler accepts that parcel.

An agent's check is a careful look by a person. It is not a customs, security or laboratory check, and it doesn't replace the sender's duty to be truthful.

### 2. Your account

- You must be at least 18 and able to enter a binding contract.
- Give true information and keep it up to date. One person, one account.
- Keep your password private. You are responsible for what happens on your account. Tell us at once at {support} if you think someone else has used it.
- Admin accounts must use two-step login.

### 3. Identity checks

Every sender and traveler verifies their identity with a passport or national identity card (other documents aren't accepted) and a live face check. The check is done automatically by our verification partner, Didit, and a person at EBAN reviews any check that is unclear or that you ask us to look at again. We may refuse, pause or remove an account if a check fails or something doesn't add up. An approved check means the documents looked genuine to us at the time; it is not a guarantee of anyone's honesty or behaviour.

### 4. Sending items

As a sender you must:

- describe the item truthfully, including its contents, weight and value;
- describe everything in the parcel. With no agent, list every item. Add photos when you book or later, up to the drop-off. The traveler can ask for photos before accepting, or accept without them;
- bring the parcel open, so the EBAN agent or the traveler can check everything inside. Don't add anything that isn't in your list, photos or description;
- make sure it is legal to export from the departure country and import into the destination country, and pay any duties or taxes due;
- never send anything on the prohibited list (section 6).

The item details are locked once a traveler accepts. To change them, cancel and create a new request.

### 5. Carrying items

As a traveler you must:

- only accept items you are willing and allowed to carry;
- with no agent, open the parcel and check every item against the sender's list and photos before you take it. If something isn't on the list, don't take it;
- with an EBAN agent, keep the seal closed and hand the parcel to our agent on arrival;
- refuse anything that looks prohibited, unsafe or different from its description;
- with no agent, take a photo of the parcel when you collect it and again when you deliver it, through the app;
- follow your airline's rules and declare items to customs when required;
- with no agent, deliver to the recipient at the place agreed in the chat, and mark it delivered only when you have.

You are carrying the item in your own name. Customs and airport authorities treat you as responsible for what is in your luggage.

### 6. Prohibited items

Never send or carry:

- cash, cheques, bearer bonds, precious metals or stones;
- weapons, ammunition, explosives, flammable or pressurised items;
- drugs, unprescribed medicine or controlled substances;
- fresh meat, fresh produce or unsealed food;
- counterfeit goods, stolen goods, or anything illegal in either country;
- goods over customs allowances, or anything an airline or customs authority restricts.

Travelers can also list items they won't carry, and can decline any request. EBAN may remove listings and accounts linked to prohibited items and report them to the authorities.

### 7. Prices, fees and payment

- **EBAN sets the prices.** They depend on the weight and on whether you use an EBAN agent. Senders see one full price before they book, and travelers see what they earn before they accept. The current prices are in the app and on our prices page.
- The sender's price covers the traveler's pay and EBAN's fee. With an EBAN agent it also covers the check, the seal and transport to the departure airport.
- With no agent, the sender pays less and the traveler earns more, because the traveler checks the parcel.
- We can change our prices. A change never affects a booking you have already paid for.
- **Payments are in Mauritian rupees only for now.** Prices are set in US dollars, and the app shows the rupee amount to send and the rate used. Someone else may pay for the sender, using the sender's payment reference. We can't confirm a payment in another currency.
- The sender pays the full amount to EBAN by the methods shown in the app, using the payment reference, and uploads proof of payment. EBAN confirms the money arrived before the parcel is handed over. Don't hand over or collect a parcel before the app shows it as paid.
- **With an EBAN agent,** the traveler is paid after our agent receives the parcel on arrival.
- **With no agent,** EBAN holds the payment until delivery is confirmed, then pays the traveler. If the sender doesn't confirm or report a problem within **72 hours** of the traveler marking the item delivered, the payment is released to the traveler automatically.
- Travelers must keep their payout details correct. We are not responsible for payments sent to details you gave us.

### 8. Cancellations and refunds

- A sender can cancel at no cost before paying.
- A booking that isn't paid within **48 hours** of being made is cancelled automatically.
- **The sender cancels after paying,** before the agreed drop-off day, or with an EBAN agent before we have the parcel: EBAN refunds **the traveler's part of the price plus $5** and keeps the rest.
- **EBAN refuses the parcel at drop-off** because it doesn't match the sender's photos or description, isn't allowed, or is heavier than booked: EBAN refunds **the traveler's part** of the price and keeps its own part, because the check was done.
- **With no agent, the sender cancels on the agreed drop-off day or later:** the sender is refunded everything **except $8 for a parcel of up to 5 kg, or $10 for a heavier one**. That pays the traveler for the wasted trip and covers EBAN's fee. If the traveler didn't come, report an issue instead of cancelling, and EBAN will look into it.
- **With no agent, the traveler refuses the parcel at the drop-off** because it doesn't match the sender's list or photos, isn't allowed, or the sender won't let them check it: the sender is refunded everything **except $8 for a parcel of up to 5 kg, or $10 for a heavier one**. That pays the traveler for the wasted trip and covers EBAN's fee.
- **The traveler or EBAN cancels for any other reason**, or EBAN can't put the parcel on a flight: the sender is refunded **in full**.
- **The parcel is lost or damaged, or its seal is broken, while with the traveler or EBAN:** the sender is refunded **in full** once EBAN has looked into it.
- Refunds are paid in Mauritian rupees, **at the same rate as the payment**, even if the rate has changed since. Dollar amounts in this section are converted at that rate.
- Refunds go back to the account the payment came from. EBAN pays any transfer fee for sending the refund.

### 9. Meeting and calling (no agent)

- The chat opens once EBAN has confirmed the payment. The sender and the traveler use it to agree where and when to meet, in both countries. Each place counts only when both have agreed to it in the app.
- Either person can ask to change an agreed place or time. The old one stays until the other person agrees.
- Free calls in the app open on the days you agreed to meet, and stay open after that until the parcel is handed over. Phone numbers are not shown to each other.
- Meet in a public place. The recipient gives the traveler the 4-digit code only once the parcel is in their hands.

### 10. Problems and disputes

If an item doesn't arrive, arrives damaged, or something else goes wrong, report it in the app as soon as you can. With no agent, report it before the 72-hour release. The payment then stays held while EBAN reviews the messages, photos and receipts on the request. EBAN may release the payment to the traveler, refund the sender, or return the request to "delivered". Our decision on where the held payment goes is final within EBAN, but it doesn't stop you from taking the matter up with the other person or the courts.

### 11. Behaviour

Be honest and respectful. Don't use EBAN to harass anyone, to arrange deals outside the platform to avoid fees, or to share other people's personal details. Keep messages about the delivery. Ratings must be truthful.

### 12. Our responsibility

- EBAN doesn't own the items or fly with them, and isn't responsible for their loss, damage, delay or seizure, or for anything a sender or traveler does or fails to do. Our responsibility for a request is limited to the payment the sender made for it, including when our agent has the parcel. With no agent, EBAN hasn't seen the parcel and can't confirm what is inside.
- We aim to keep the service running but don't promise it will always be available or error-free.
- Nothing in these terms limits liability that the law doesn't allow us to limit, such as for fraud, or for death or personal injury caused by our negligence.

### 13. Suspending or closing accounts

You can close your account at any time by contacting us. We may pause or close an account that breaks these terms, fails identity checks, or puts others at risk. Requests already paid for are settled first.

### 14. Changes

We may update these terms. We will tell you in the app or by email before important changes take effect, and ask you to agree to the new version.

### 15. Law and disputes

These terms are governed by the laws of Mauritius. Disputes go to the courts of Mauritius, but if you are a consumer you also keep any right to bring a claim in the country where you live.

### 16. Contact

**{entity}**, {address} · {support}
`);

export const PRIVACY_MD = fill(`*Last updated: ${longDate(PRIVACY_VERSION)}*

This policy explains what personal information EBAN collects, why, who sees it, how long we keep it, and your rights. **{entity}**, based in {address}, is responsible for your information (the "data controller"). Contact our data protection officer at {privacy}.

EBAN is used by people in many countries. Wherever you live, we apply the protections in this policy as a minimum, and you keep any extra rights your own country's data protection law gives you.

### 1. What we collect

| What | Examples | Where it comes from |
| --- | --- | --- |
| Account details | Name, email, phone number, country, whether you send or travel, password (stored scrambled; we can't read it) | You, at sign-up and on your profile |
| Identity checks | Your passport or national ID card and a live face check, done through our verification partner Didit. EBAN keeps the result, the document type, the issuing country and the date. If automatic checks are unavailable: a photo of your document and a 12-second face video with a code you read out, and our review decision | You, through Didit |
| Trips and requests | Routes, dates, free luggage space, item type, description, weight and value, photos of the items, and the meeting places and times you agree | You |
| Payments | Amounts, payment reference, your screenshot or receipt of the transfer, refund and payout records | You and our records |
| Payout details | Bank or mobile money account for travelers | You |
| People helping with a parcel | Name and phone number of the person dropping it off or collecting it | The sender |
| Route waitlist | Your route, whether you send or travel, your name, and your email or WhatsApp number | You |
| Delivery proof | Photos of the item at collection and delivery, the handover signature, the 4-digit delivery code and when it was entered | The traveler and our records |
| Messages and reviews | Chat messages on a request, ratings and comments, problem reports, feedback | You and the other person on the request |
| Calls | Who called whom on which request, when, how long the call lasted and whether it was answered. We never record or store what is said | Our records |
| Agreements | Which version of these terms and this policy you agreed to, and when | Our records |
| Notifications | What we told you and when (in the app, on your devices, and by email for important things). If you turn on device notifications: a notification token for each device and a short description of it, such as "Android, Chrome" | Our records, and your device |
| Technical | IP address, device and browser type, sign-in times, error logs | Your device, through our hosting providers |

We don't use advertising or tracking cookies. The app stores your sign-in in your browser's local storage so you stay signed in, and keeps a copy of the app's files so it opens on a bad connection.

**Device notifications.** If you turn on notifications, we store a notification token for your device and a short description of it (for example "Android, Chrome") so we can send you updates, even when EBAN is closed. The message passes through your browser or phone maker's notification service (such as Google or Apple) to reach you. The token can only be used to send notifications to that device; it doesn't give us your phone number, location or anything else on it. You can turn notifications off at any time on your profile or in your device settings, and signing out removes the token for that device.

### 2. Why we use it

| Purpose | Legal basis |
| --- | --- |
| Running your account and matching senders with travelers | Performing our contract with you |
| Checking identities and preventing fraud, smuggling and misuse | Our legitimate interest in a safe marketplace, and your consent for the face check (which uses your facial image) |
| Holding and releasing payments, refunds and payouts | Performing our contract; keeping financial records is a legal obligation |
| Settling disputes using messages, photos and receipts | Our legitimate interest, and to establish or defend legal claims |
| Sending notifications and account emails | Performing our contract. Device notifications are optional and you can turn them off at any time. We email you only about important things (identity check results, refunds, payouts and reported problems), and you can turn those emails off on your profile |
| Keeping a record of what our admins change | Our legitimate interest in accountability and security |
| Responding to authorities | Legal obligation, where a valid request is made |

We don't sell your information and don't use it for advertising. Identity checks are decided automatically by Didit, which compares your face with your document and checks the document is genuine. If a check is declined, you can try again, or contact us and a person at EBAN will review it. Unclear results always go to a person.

### 3. Who sees it

- **The other person on your request** sees your first name, rating, verification badge, the request details, messages, and the collection and delivery photos. Payment receipts are seen only by the sender who uploaded them and EBAN.
- **The traveler carrying a parcel with no agent** sees the recipient's name and phone number from the agreed pick-up day, so they can hand the parcel over. With an EBAN agent, the traveler doesn't see them. Senders and travelers don't see each other's phone numbers. The delivery code is shown only to the sender (who passes it to the recipient) and EBAN. Senders: only add a recipient who has agreed to their details being shared this way.
- **EBAN agents** see parcel details, photos and receipts, the messages you send to EBAN, and the names and phone numbers of the people dropping off and collecting.
- **EBAN admins** see what they need to review identities, confirm payments and settle disputes. Every admin change is recorded in an audit log that can't be edited, and admin accounts require two-step login.
- **Service providers** that run EBAN for us, under contracts that limit them to our instructions:
  - Supabase: database, file storage and sign-in (data stored in Ireland, EU)
  - Vercel: hosts the website
  - Cloudflare: relays call audio when two phones can't connect directly (the audio is encrypted and passes through without being stored)
  - Didit: checks identity documents and does the live face check. Didit stores the document images and face check under its own security and retention rules; EBAN receives only the result
  - Resend: sends account emails and important updates (Ireland, EU)
  - Google, Apple or Mozilla: deliver notifications to your phone or computer, if you turn them on (they receive the notification text and your device's token)
  - Our bank and mobile money providers: payments and payouts
- **Authorities** (police, customs, courts, regulators) when the law requires it or to protect someone's safety.

### 4. Information sent abroad

EBAN is based in Mauritius and serves people in many countries. Your information is stored in Ireland (EU) and may be handled by our providers in other countries, including the United States. We only use providers that commit to protecting it to the standard of the laws that apply to us, and we use contractual safeguards where the law requires them.

### 5. How long we keep it

| Information | Kept for |
| --- | --- |
| ID images and face videos | 30 days after our review decision; we keep only the result (approved or declined, date, reviewer) |
| Requests, messages, delivery photos, receipts | 2 years after the request is completed or cancelled, in case of disputes |
| Payment and payout records | 7 years, as required for accounting and tax |
| Admin audit log and agreement records | 7 years |
| Notifications | 90 days after you read them |
| Device notification tokens | Until you turn notifications off, sign out on that device, or the device stops accepting them |
| Your account | Until you close it, or 3 years without signing in; then deleted or anonymised except where we must keep records |

### 6. How we protect it

Information travels encrypted. ID images, face videos, photos and receipts sit in private storage that only the right people can open, through links that expire. Each person can only reach their own records, enforced by the database itself. Admins use two-step login. If a breach is likely to put you at risk, we will tell you and the regulator without undue delay (in Mauritius, within 72 hours where feasible).

### 7. Your rights

You can ask us to:

- give you a copy of your information;
- correct anything wrong;
- delete your information, where we don't have to keep it;
- restrict or object to how we use it;
- withdraw consent (for example to the face video), which may mean we can't keep your account active.

Email {privacy}. We reply within one month. You can also complain to the data protection regulator in the country where you live. For the countries most of our users come from:

| Where you live | Regulator | Main law |
| --- | --- | --- |
| Mauritius | Data Protection Office | Data Protection Act 2017 |
| Ghana | Data Protection Commission | Data Protection Act 2012 (Act 843) |
| Nigeria | Nigeria Data Protection Commission (NDPC) | Nigeria Data Protection Act 2023 |
| Kenya | Office of the Data Protection Commissioner (ODPC) | Data Protection Act 2019 |
| South Africa | Information Regulator | Protection of Personal Information Act (POPIA) |
| United Kingdom | Information Commissioner's Office (ICO) | UK GDPR and Data Protection Act 2018 |
| EU countries | Your national data protection authority | GDPR |
| Anywhere else | Your national data protection authority, if there is one | Your national law |

### 8. Children

EBAN is only for people aged 18 and over. We don't knowingly collect information about children. If you think a child has an account, tell us and we will delete it.

### 9. Changes

If we change this policy in a way that matters, we will tell you in the app or by email before it takes effect, and ask you to agree to the new version.

### 10. Contact

**{entity}**, {address} · {privacy}
`);
