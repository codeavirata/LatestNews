import { config } from "../config.ts";

/* The owner's own text, kept in English and word for word. Change UPDATED whenever the wording changes. */
const EFFECTIVE = "December 24, 2026", UPDATED = "December 24, 2026";
const HOST = new URL(config.siteUrl).host;

export const POLICY_TITLE = "User Policy & Terms of Use";
export const Policy = () => <div lang="en">
  <p>Effective Date: {EFFECTIVE}<br />Last Updated: {UPDATED}<br />Website: <a href="/">{config.siteUrl}</a></p>
  <p>Welcome to {HOST} (the "Site"), an independent news and information publication. By accessing, browsing, or using this Site and its associated content or services (collectively, the "Services"), you agree to be bound by this User Policy &amp; Terms of Use ("Terms"). If you do not agree with any part of these Terms, please discontinue use of the Site.</p>
  <h2>1. Nature of the Service &amp; Content Disclaimer</h2>
  <ul>
    <li><b>Informational Purpose:</b> All news reports, articles, updates, and explainers published on the Site are provided for general informational and public-awareness purposes only. Content on the Site does not constitute legal, financial, medical, or professional advice.</li>
    <li><b>Independent Reporting:</b> We strive to deliver timely, clear, and accurate coverage across public affairs, national developments, and official announcements. Because news and official notifications evolve rapidly, readers should always verify critical details (such as deadlines, eligibility criteria, or policy changes) with the relevant official authorities before acting on them.</li>
  </ul>
  <h2>2. Permitted Use &amp; Intellectual Property</h2>
  <ul>
    <li><b>Personal, Non-Commercial Access:</b> You may access, read, and share links to pages on the Site for personal, non-commercial use.</li>
    <li><b>Prohibited Uses:</b> Unless explicitly authorized in writing by the Site, you may not:
      <ul>
        <li>Scrape, systematically copy, republish, mirror, frame, or redistribute original articles, graphics, branding, or site structure from the Site.</li>
        <li>Use automated tools, bots, or crawlers in a manner that places an unreasonable load on the Site or bypasses technical safeguards.</li>
        <li>Use original content published on this Site to train, fine-tune, or populate commercial artificial intelligence or machine learning models without prior written permission.</li>
      </ul></li>
    <li><b>Attribution &amp; Fair Dealing:</b> Brief excerpts of our articles may be quoted for commentary, criticism, or reporting under applicable copyright laws, provided clear attribution and a direct link to the original page on the Site are included.</li>
    <li><b>Third-Party Rights:</b> Any third-party names, logos, official references, or trademarks mentioned in reporting remain the property of their respective owners.</li>
  </ul>
  <h2>3. User Conduct</h2>
  <p>By using the Site, you agree not to:</p>
  <ul>
    <li>Upload, transmit, or share any content that is unlawful, defamatory, obscene, harassing, hateful, or harmful to others.</li>
    <li>Impersonate the Site, its contributors, or any third party, or knowingly circulate fabricated content attributed to the Site.</li>
    <li>Attempt to probe, scan, exploit, or disrupt the Site's servers, infrastructure, or security controls.</li>
    <li>Interfere with advertisements or artificially manipulate traffic, impressions, or clicks.</li>
  </ul>
  <p>If interactive features (such as comments or reader submissions) are enabled, we reserve the right to moderate, edit, hide, or remove any submission that violates these Terms or applicable law, without prior notice.</p>
  <h2>4. Third-Party Advertisements &amp; External Links</h2>
  <ul>
    <li><b>Advertising (Google AdSense):</b> The Site may display third-party advertisements, including ads served by Google AdSense. Third-party vendors, including Google, may use cookies or similar technologies to serve ads based on a user's prior visits to this Site or other websites. Users may manage their personalized ad preferences through <a href="https://adssettings.google.com">Google's Ad Settings</a>.</li>
    <li><b>External Links:</b> Articles may include links to external websites for reference or context. We do not control, endorse, or assume responsibility for the content, availability, accuracy, or privacy practices of third-party websites.</li>
  </ul>
  <h2>5. Privacy &amp; Data Protection</h2>
  <p>Your use of the Site is also governed by our <a href="/privacy">Privacy Policy</a>, which outlines how technical logs, analytics, cookies, and any voluntarily submitted information are handled in accordance with the Digital Personal Data Protection Act, 2023 (India).</p>
  <h2>6. Corrections, Clarifications &amp; Takedown Requests</h2>
  <ul>
    <li><b>Editorial Accuracy:</b> We are committed to factual accuracy and fair reporting. If you believe an article contains a factual error, omission, or misrepresentation, please <a href="/contact?topic=correction">notify us</a> with the article URL and supporting details. Verified errors will be reviewed and corrected promptly.</li>
    <li><b>Copyright &amp; Legal Requests:</b> If you are a rights holder or authorized representative requesting a correction, attribution update, or content removal, please submit a <a href="/contact?topic=copyright">written notice</a> to the Grievance Officer listed in Section 9.</li>
  </ul>
  <h2>7. Disclaimers &amp; Limitation of Liability</h2>
  <ul>
    <li>The Services are provided on an "as is" and "as available" basis without warranties of any kind, express or implied, including warranties of merchantability, fitness for a particular purpose, or non-infringement.</li>
    <li>We do not warrant that the Site will be uninterrupted, error-free, or completely free of technical issues or harmful components.</li>
    <li>To the maximum extent permitted by law, the Site and its operators shall not be liable for any direct, indirect, incidental, special, or consequential damages arising from your access to, reliance on, or inability to use the Site or any linked external resource.</li>
  </ul>
  <h2>8. Governing Law &amp; Jurisdiction</h2>
  <p>These Terms shall be governed by and construed in accordance with the laws of India, including the Information Technology Act, 2000 and applicable rules thereunder. Any disputes arising out of or relating to the use of the Site shall be subject to the exclusive jurisdiction of the competent courts in Rajasthan, India.</p>
  <h2>9. Grievance Redressal &amp; Contact Information</h2>
  <p>In accordance with the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021, you may contact the Grievance Officer for any inquiries, complaints, corrections, or legal notices:</p>
  <ul>
    <li>Designation: Grievance Officer / Site Administrator</li>
    <li>Use <a href="/contact?topic=grievance">contact us form</a> for any query</li>
    <li>Location: Rajasthan, India</li>
    <li>Website: <a href="/">{config.siteUrl}</a></li>
  </ul>
  <p>Complaints will generally be acknowledged within 24–48 hours and resolved within 15 days of receipt, in line with applicable guidelines.</p>
  <h2>10. Updates to This Policy</h2>
  <p>We may update these Terms periodically to reflect operational, technical, or legal changes. Revised versions will be posted on this page with an updated "Last Updated" date. Continued use of the Site after changes take effect constitutes acceptance of the updated Terms.</p>
</div>;
