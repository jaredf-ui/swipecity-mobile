#!/usr/bin/env python3
"""Builds SwipeCity's public pages (privacy, terms, support) into apps/web/public, so Firebase Hosting
serves them at /privacy, /terms and /support next to the web build.

The app is phone-only; these pages exist because the App Store needs a privacy policy URL and a
support URL. Edit the text here, run `python3 site/build.py`, then deploy hosting.
Contact details live in CONTACT below and in apps/web/src/config/contact.js (keep them the same).
"""
import html, pathlib

CONTACT = {
    "email": "swipecityllc@gmail.com",  # owner to choose; build refuses to run until it is set
    "operator": "SwipeCity LLC",
    "updated": "December 27, 2026",
}
OUT = pathlib.Path(__file__).resolve().parent.parent / "apps" / "web" / "public"

CSS = """
*{box-sizing:border-box}body{margin:0;background:#F4F4F2;color:#111;font:16px/1.6 'Inter Tight',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}
header{background:#111;color:#fff}header .in{max-width:760px;margin:0 auto;padding:14px 20px;display:flex;align-items:center;justify-content:space-between;gap:12px}
header a{color:#fff;text-decoration:none}.brand{font-weight:800;letter-spacing:-.02em;font-size:20px;display:flex;align-items:center;gap:10px}
.dot{width:14px;height:14px;border-radius:50%;background:#FFC20E;display:inline-block}nav a{margin-left:16px;font-size:14px;opacity:.9}nav a:hover{opacity:1;text-decoration:underline}
main{max-width:760px;margin:0 auto;padding:28px 20px 60px}h1{font-size:34px;line-height:1.1;letter-spacing:-.03em;margin:0 0 6px}
h2{font-size:20px;margin:32px 0 6px;padding-top:14px;border-top:2px solid #111}h3{font-size:16px;margin:18px 0 4px}
.meta{color:#4A4A4A;font-size:14px;margin:0 0 20px}a{color:#111}.card{background:#fff;border:1px solid #E2E2E2;border-radius:16px;padding:18px 20px;margin:16px 0}
.mail{display:inline-block;background:#FFC20E;color:#111;font-weight:700;padding:10px 16px;border-radius:999px;text-decoration:none}
footer{max-width:760px;margin:0 auto;padding:0 20px 40px;color:#4A4A4A;font-size:13px}ul{padding-left:22px}li{margin:4px 0}
"""

def page(slug, title, body):
    e = html.escape(CONTACT["email"])
    body = body.replace("{EMAIL}", f'<a href="mailto:{e}">{e}</a>').replace("{OPERATOR}", CONTACT["operator"]).replace("{UPDATED}", CONTACT["updated"])
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(title)} · SwipeCity</title><meta name="description" content="{html.escape(title)} for SwipeCity, the swipe-to-shop local marketplace app.">
<link rel="canonical" href="https://swipecity-marketplace.web.app/{slug}"><style>{CSS}</style></head><body>
<header><div class="in"><a class="brand" href="/support"><span class="dot"></span>SwipeCity</a><nav><a href="/support">Support</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></nav></div></header>
<main>{body}</main><footer>&copy; 2026 {CONTACT["operator"]}. SwipeCity is a local marketplace app for iPhone.</footer></body></html>"""

SUPPORT = """<h1>Support</h1><p class="meta">We answer every message, usually within one business day.</p>
<div class="card"><p><strong>Contact us:</strong> {EMAIL}</p><p>Please include the email address on your SwipeCity account and, for a problem with a listing or a person, their name or the listing title.</p></div>
<h2>Common questions</h2>
<h3>How do I delete my account?</h3><p>In the app, open your Profile and tap <strong>Delete Account</strong>. This works in both buyer and seller mode. It permanently removes your profile, listings, photos, interests, chats and messages. If you can't sign in, email us from the address on the account and we'll delete it for you.</p>
<h3>How do I report a listing or a person?</h3><p>Tap <strong>Report</strong> on the listing, or open the chat and tap <strong>Report</strong>. You can also <strong>Block</strong> a person from the chat: you won't see their listings or messages again. We review every report within 24 hours and remove content and accounts that break our rules.</p>
<h3>How do payments work?</h3><p>SwipeCity doesn't handle payments. Buyers and sellers agree on price and payment themselves, in person.</p>
<h3>I forgot my password.</h3><p>On the sign-in screen, tap <strong>Forgot password</strong> and we'll email you a reset link. Not there? Email us and we'll help.</p>
<h2>Staying safe when you meet</h2>
<ul><li>Meet in a busy public place in daylight. Many police stations offer a safe exchange spot.</li><li>Bring a friend, or tell someone where you're going.</li>
<li>Inspect the item before you pay. Never send money or gift cards before you've seen it.</li><li>Keep the conversation in SwipeCity chat, so you can report it if something goes wrong.</li>
<li>If something feels wrong, walk away and report it.</li></ul>"""

PRIVACY = """<h1>Privacy policy</h1><p class="meta">Last updated {UPDATED}. SwipeCity is operated by {OPERATOR} ("we", "us").</p>
<p>This policy explains what the SwipeCity iPhone app collects, why, who it's shared with, and how to delete it. We don't sell your data, we don't show ads, and we don't track you across other apps or websites.</p>
<h2>What we collect</h2>
<ul><li><strong>Account details:</strong> your email address, name, and an optional profile photo.</li>
<li><strong>Listings you post:</strong> photos, title, description, price, category, condition and the city you choose.</li>
<li><strong>Messages:</strong> chats between buyers and sellers.</li>
<li><strong>Activity in the app:</strong> listings you like (swipe right on), save or pass on, the interests you send and receive, and the categories, cities and search keyword you pick to shape your feed.</li>
<li><strong>Safety records:</strong> reports you make, and the people and listings you block or hide.</li></ul>
<p>We don't collect your location (you choose a city yourself), contacts, payment details, advertising identifiers, or crash and diagnostic data.</p>
<h2>How we use it</h2>
<ul><li>To run the marketplace: show listings, deliver interests and messages, and keep your account signed in.</li>
<li>To shape your feed around the categories and cities you choose.</li><li>To keep people safe: review reports, remove content that breaks our rules, and stop abuse.</li>
<li>To answer you when you contact support.</li></ul>
<h2>What other people see</h2><p>Your name, profile photo and listings are visible to other SwipeCity users. Your messages are visible only to the person you're chatting with. Your email address is never shown to other users.</p>
<h2>Service providers</h2>
<ul><li><strong>Google Firebase</strong> stores your account, listings, photos and messages, and handles sign-in. <a href="https://firebase.google.com/support/privacy">Firebase privacy</a>.</li>
<li><strong>Anthropic (AI photo auto-fill):</strong> only when you use auto-fill while creating a listing, the photos you choose are sent to Anthropic's Claude AI to suggest a title, description, category and price. Nothing is sent unless you tap auto-fill. Anthropic processes the photos to return the suggestion and does not use them to train its models. <a href="https://www.anthropic.com/legal/privacy">Anthropic privacy</a>.</li></ul>
<p>We may also share information if the law requires it, or to protect someone's safety.</p>
<h2>Deleting your data</h2><p>In the app, open your Profile and tap <strong>Delete Account</strong>. We permanently delete your profile, listings, photos, interests, chats and messages. We keep reports about rule-breaking for up to one year to prevent abuse, and a daily count of auto-fill uses for billing limits. You can also email {EMAIL} and we'll delete your account for you.</p>
<h2>Security</h2><p>Data is encrypted in transit and stored with Google Firebase. Access to other people's profiles and private data is restricted by security rules.</p>
<h2>Children</h2><p>SwipeCity is not for children under 13, and we don't knowingly collect information from them. If you believe a child has an account, contact us and we'll delete it.</p>
<h2>Your rights</h2><p>You can see and edit your details in the app, and delete your account at any time. Depending on where you live, you may have more rights, such as getting a copy of your data. Email {EMAIL} and we'll respond within 30 days.</p>
<h2>Changes</h2><p>If we change this policy in a way that matters, we'll tell you in the app before the change takes effect.</p>
<h2>Contact</h2><p>{EMAIL}</p>"""

TERMS = """<h1>Terms of service</h1><p class="meta">Last updated {UPDATED}. These terms are an agreement between you and {OPERATOR}.</p>
<p>By creating an account or using SwipeCity, you agree to these terms and to our <a href="/privacy">privacy policy</a>.</p>
<h2>Who can use SwipeCity</h2><ul><li>You must be at least 13 years old, and old enough to buy and sell where you live. If you're under 18, use SwipeCity only with a parent or guardian's permission.</li>
<li>Give accurate account details and keep your password private. You're responsible for what happens on your account.</li></ul>
<h2>What SwipeCity is</h2><p>SwipeCity helps people find local items for sale and connect with sellers. We are not a party to any sale. We don't handle payments, inspect items, or guarantee that a listing, a buyer or a seller is genuine. Buyers and sellers deal with each other directly and at their own risk.</p>
<h2>Zero tolerance for objectionable content and abusive users</h2>
<p>We have no tolerance for objectionable content or abusive behavior. That includes harassment, threats, hate speech, sexual or violent content, scams, and illegal items. Anyone can report a listing or a person, and block a person, from inside the app. We review reports within 24 hours, remove content that breaks these rules, and ban the accounts that posted it.</p>
<h2>Rules for listings and messages</h2><p>You may not:</p>
<ul><li>Post false, misleading or fraudulent listings, or photos you don't have the right to use.</li>
<li>Sell prohibited items: weapons, ammunition and explosives; drugs, alcohol, tobacco and vaping products; prescription medicines; stolen goods; counterfeit items; adult content; live animals; recalled or unsafe products; or anything illegal where you or the buyer live.</li>
<li>Harass, threaten, scam or spam other users, or ask them to pay before seeing an item.</li><li>Collect other users' information, or use bots, scrapers or automation.</li></ul>
<h2>Your content</h2><p>You own the listings, photos and messages you post. You give us permission to store and show them to run SwipeCity. You're responsible for what you post, and we may remove anything that breaks these terms.</p>
<h2>AI auto-fill</h2><p>Auto-fill suggestions are generated by AI and may be wrong. Check every suggested title, description, category and price before you publish. You're responsible for your listing.</p>
<h2>Ending your account</h2><p>You can delete your account at any time in the app. We may suspend or delete accounts that break these terms, or to protect other users.</p>
<h2>Disclaimers</h2><p>SwipeCity is provided "as is". To the fullest extent the law allows, we aren't liable for items, transactions, meetings, or anything other users say or do, and our total liability to you is limited to $100.</p>
<h2>Changes</h2><p>We may update these terms. If a change matters, we'll tell you in the app before it takes effect. Continuing to use SwipeCity means you accept the update.</p>
<h2>Governing law</h2><p>These terms are governed by the laws of the State of Delaware, United States, without regard to conflict-of-law rules.</p>
<h2>Apple</h2><p>These terms are between you and {OPERATOR}, not Apple. Apple is not responsible for SwipeCity or its content, has no obligation to provide support for it, and is a third-party beneficiary of these terms with the right to enforce them against you.</p>
<h2>Contact</h2><p>{EMAIL}</p>"""

def main():
    if CONTACT["email"].startswith("__"):
        raise SystemExit("Set CONTACT['email'] in site/build.py first (the support address shown on every page).")
    OUT.mkdir(exist_ok=True)
    for slug, title, body in [("support", "Support", SUPPORT), ("privacy", "Privacy policy", PRIVACY), ("terms", "Terms of service", TERMS)]:
        (OUT / f"{slug}.html").write_text(page(slug, title, body))
    print("built privacy.html, terms.html, support.html in", OUT)

if __name__ == "__main__":
    main()
