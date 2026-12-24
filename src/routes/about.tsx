import { config } from "../config.ts";

/* The owner's own text, kept in English and word for word. */
const HOST = new URL(config.siteUrl).host;

export const ABOUT_TITLE = "About Us";
export const About = ({ s }: { s: Record<string, string> }) => <div lang="en">
  <p>Welcome to {HOST} — an independent digital news and information platform dedicated to delivering clear, timely, and reliable updates on what matters most.</p>
  <p>In a world crowded with noise, sensationalism, and endless scrolling, our goal is simple: cut through the clutter and give you the facts clearly and concisely.</p>
  <h2>What We Cover</h2>
  <p>We focus on bringing you straightforward, well-organized reporting across key areas of public interest, including:</p>
  <ul>
    <li><b>National &amp; Public Affairs:</b> Major policy updates, governance developments, and key national news.</li>
    <li><b>Official Announcements &amp; Notifications:</b> Important releases, public notices, and developments from institutions and agencies.</li>
    <li><b>Economy, Technology &amp; Current Events:</b> Emerging trends, major announcements, and developments shaping everyday life.</li>
  </ul>
  <h2>Our Approach</h2>
  <ul>
    <li><b>Clarity Over Clutter:</b> We write in a crisp, readable format designed to help you grasp the core story quickly—without unnecessary filler or clickbait.</li>
    <li><b>Accuracy &amp; Transparency:</b> We prioritize factual reporting. If a detail is updated or an error is identified, we revise our coverage promptly to keep our readers accurately informed.</li>
    <li><b>Independent Perspective:</b> Our editorial focus is driven solely by relevance and public value. We present updates neutrally so you can form your own view.</li>
  </ul>
  <h2>Stay Connected</h2>
  <p>We value feedback from our readers. Whether you want to suggest a topic, point out a factual update, or get in touch with our team, feel free to reach out:</p>
  <ul>
    <li><a href="/contact">Contact us</a></li>
    <li>Website: <a href="/">{config.siteUrl}</a></li>
  </ul>
  <p>Thank you for making us part of your daily reading.</p>
  {s.publisher_name && <><h2>Publisher</h2><p>{s.publisher_name}{s.publisher_address && <><br />{s.publisher_address}</>}</p></>}
</div>;
