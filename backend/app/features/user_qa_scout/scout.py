"""Scout agent that explores websites to discover user flows."""

import gzip
import hashlib
import inspect
import json
import time
import uuid
from typing import Any, Callable, Dict, List, Optional, Set
from urllib.parse import urlparse

import structlog
from playwright.async_api import Page, async_playwright

from backend.app.core.config import settings
from backend.app.utils.artifact_storage import get_s3_url

logger = structlog.get_logger(__name__)


class ScoutEvent:
    """Represents a scout exploration event."""

    def __init__(
        self,
        event_type: str,
        url: str,
        data: Dict[str, Any],
        timestamp: Optional[float] = None,
    ):
        self.type = event_type
        self.url = url
        self.data = data
        self.timestamp = timestamp or time.time()

    def to_dict(self) -> Dict[str, Any]:
        """Convert to dictionary for serialization."""
        return {
            "type": self.type,
            "url": self.url,
            "data": self.data,
            "timestamp": self.timestamp,
        }


class Scout:
    """Autonomous web crawler that discovers user flows."""

    def __init__(
        self,
        entry_url: str,
        max_pages: int = 200,
        max_depth: int = 10,
        max_links_per_page: int = 50,
    ):
        self.entry_url = entry_url
        self.max_pages = max_pages
        self.max_depth = max_depth
        self.max_links_per_page = max_links_per_page
        self.base_domain = urlparse(entry_url).netloc

        # State tracking
        self.visited_urls: Set[str] = set()
        self.visited_hashes: Set[str] = set()
        self.events: List[ScoutEvent] = []
        self.pages_discovered = 0
        self.events_captured = 0

        # Progress callback
        self.progress_callback: Optional[Callable[[Dict[str, Any]], Any]] = None

    def set_progress_callback(self, callback: Any) -> None:
        """Set callback for progress updates."""
        self.progress_callback = callback

    async def _emit_progress(
        self, current_url: str, message: Optional[str] = None
    ) -> None:
        """Emit progress update."""
        if self.progress_callback is not None:
            logger.debug("Emitting progress", message=message)
            progress_data = {
                "pages_discovered": self.pages_discovered,
                "events_captured": self.events_captured,
                "current_url": current_url,
                "message": message,
            }

            # Check if callback is async (coroutine function) or sync
            if inspect.iscoroutinefunction(self.progress_callback):
                await self.progress_callback(progress_data)
            else:
                # Call sync callback directly
                self.progress_callback(progress_data)

    def _normalize_url(self, url: str) -> str:
        """Normalize URL for deduplication."""
        parsed = urlparse(url)
        # Remove fragment and trailing slash
        normalized = f"{parsed.scheme}://{parsed.netloc}{parsed.path.rstrip('/')}"
        if parsed.query:
            normalized += f"?{parsed.query}"
        return normalized

    def _should_visit_url(self, url: str) -> bool:
        """Check if URL should be visited."""
        try:
            parsed = urlparse(url)

            # Only visit same domain
            if parsed.netloc != self.base_domain:
                return False

            # Skip non-HTTP(S) URLs
            if parsed.scheme not in ["http", "https"]:
                return False

            # Skip already visited
            normalized = self._normalize_url(url)
            if normalized in self.visited_urls:
                return False

            # Skip common non-page URLs
            excluded_extensions = {
                ".pdf",
                ".jpg",
                ".jpeg",
                ".png",
                ".gif",
                ".svg",
                ".css",
                ".js",
                ".ico",
                ".xml",
                ".json",
                ".zip",
                ".doc",
                ".docx",
                ".xls",
                ".xlsx",
                ".ppt",
                ".pptx",
            }
            path_lower = parsed.path.lower()
            if any(path_lower.endswith(ext) for ext in excluded_extensions):
                return False

            return True
        except Exception:
            return False

    def _compute_dom_hash(self, page_content: str) -> str:
        """Compute hash of page DOM for loop detection."""
        # Simple hash of visible text content
        return hashlib.sha256(page_content.encode()).hexdigest()[:16]

    async def _extract_page_info(self, page: Page) -> Dict[str, Any]:
        """Extract information from current page."""
        try:
            # Get page info
            title = await page.title()
            url = page.url

            # Extract visible text (for hashing)
            text_content = await page.evaluate(
                """
                () => {
                    const walker = document.createTreeWalker(
                        document.body,
                        NodeFilter.SHOW_TEXT,
                        {
                            acceptNode: (node) => {
                                const parent = node.parentElement;
                                if (!parent) return NodeFilter.FILTER_REJECT;
                                const tagName = parent.tagName.toLowerCase();
                                if (['script', 'style', 'noscript'].includes(tagName)) {
                                    return NodeFilter.FILTER_REJECT;
                                }
                                if (node.textContent.trim().length === 0) {
                                    return NodeFilter.FILTER_REJECT;
                                }
                                return NodeFilter.FILTER_ACCEPT;
                            }
                        }
                    );
                    const texts = [];
                    let node;
                    while (node = walker.nextNode()) {
                        texts.push(node.textContent.trim());
                    }
                    return texts.join(' ').substring(0, 10000);
                }
            """
            )

            # Extract links
            links = await page.evaluate(
                """
                () => {
                    return Array.from(document.querySelectorAll('a[href]'))
                        .map(a => ({
                            href: a.href,
                            text: a.textContent.trim().substring(0, 100)
                        }))
                        .filter(link => link.href && !link.href.startsWith('javascript:'));
                }
            """
            )

            # Extract forms
            forms = await page.evaluate(
                """
                () => {
                    return Array.from(document.querySelectorAll('form')).map(form => ({
                        action: form.action || 'current_page',
                        method: form.method || 'GET',
                        inputs: Array.from(form.querySelectorAll('input, select, textarea')).map(input => ({
                            type: input.type || input.tagName.toLowerCase(),
                            name: input.name,
                            id: input.id,
                            required: input.required
                        }))
                    }));
                }
            """
            )

            # Extract interactive elements
            interactive = await page.evaluate(
                """
                () => {
                    const buttons = Array.from(document.querySelectorAll('button, [role="button"]'));
                    const selects = Array.from(document.querySelectorAll('select'));
                    const textInputs = Array.from(document.querySelectorAll('input[type="text"], input[type="email"], input[type="password"], textarea'));

                    return {
                        button_count: buttons.length,
                        select_count: selects.length,
                        text_input_count: textInputs.length,
                        clickable_count: document.querySelectorAll('[onclick], [data-action], [data-click]').length
                    };
                }
            """
            )

            return {
                "title": title,
                "url": url,
                "dom_hash": self._compute_dom_hash(text_content),
                "links": links[:50],  # Limit to first 50 links
                "forms": forms[:10],  # Limit to first 10 forms
                "interactive": interactive,
                "text_preview": text_content[:500],
            }
        except Exception as e:
            logger.error(f"Error extracting page info: {e}")
            return {}

    async def _explore_page(self, page: Page, depth: int = 0) -> None:
        """Explore a single page and discover new URLs."""
        if depth > self.max_depth:  # Use configurable depth limit
            logger.info(f"Reached max depth {self.max_depth}, stopping exploration")
            return

        try:
            current_url = self._normalize_url(page.url)

            # Extract page information
            page_info = await self._extract_page_info(page)
            dom_hash = page_info.get("dom_hash", "")

            # Check for duplicate content
            if dom_hash and dom_hash in self.visited_hashes:
                logger.info(f"Skipping duplicate content at {current_url}")
                return

            # Mark as visited
            self.visited_urls.add(current_url)
            if dom_hash:
                self.visited_hashes.add(dom_hash)

            # Record page discovery event
            self.events.append(ScoutEvent("page_discovered", current_url, page_info))
            self.pages_discovered += 1
            self.events_captured += 1

            await self._emit_progress(
                current_url, f"Discovered page: {page_info.get('title', 'Untitled')}"
            )

            # Simulate some user interactions to trigger dynamic content
            await self._simulate_interactions(page)

            # Collect new URLs to visit
            new_urls = []
            all_links = page_info.get("links", [])
            logger.info(f"Found {len(all_links)} links on page {current_url}")

            for link in all_links:
                href = link.get("href", "")
                if href and self._should_visit_url(href):
                    new_urls.append(href)
                    logger.info(f"Will visit: {href}")
                elif href:
                    logger.debug(f"Skipping URL: {href}")

            logger.info(f"Found {len(new_urls)} new URLs to explore")

            # Visit new URLs (limited batch)
            for url in new_urls[: self.max_links_per_page]:  # Use configurable limit
                if self.pages_discovered >= self.max_pages:
                    return

                try:
                    await page.goto(url, wait_until="domcontentloaded", timeout=15000)
                    await page.wait_for_timeout(1000)  # Let dynamic content load
                    await self._explore_page(page, depth + 1)
                except Exception as e:
                    logger.warning(f"Failed to visit {url}: {e}")

        except Exception as e:
            import traceback

            logger.error(f"Error exploring page {current_url}: {e}")
            logger.error(f"Traceback: {traceback.format_exc()}")
            # Don't re-raise - continue exploring other pages

    async def _simulate_interactions(self, page: Page) -> None:
        """Simulate user interactions and record them as events."""
        try:
            current_url = page.url

            # Record viewport
            viewport = page.viewport_size
            if viewport:
                self.events.append(
                    ScoutEvent(
                        "viewport_info",
                        current_url,
                        {"width": viewport["width"], "height": viewport["height"]},
                    )
                )
                self.events_captured += 1

            # Find and interact with forms
            forms = await page.query_selector_all("form")
            for form_idx, form in enumerate(forms[:3]):  # Limit to first 3 forms
                try:
                    # Record form discovery
                    form_id = await form.get_attribute("id") or f"form-{form_idx}"
                    self.events.append(
                        ScoutEvent(
                            "form_discovered",
                            current_url,
                            {"form_id": form_id, "index": form_idx},
                        )
                    )
                    self.events_captured += 1

                    # Find inputs within the form
                    inputs = await form.query_selector_all(
                        "input[type='text'], input[type='email'], input[type='password'], textarea"
                    )
                    for input_elem in inputs[:5]:  # Limit inputs per form
                        try:
                            input_type = (
                                await input_elem.get_attribute("type") or "text"
                            )
                            input_name = await input_elem.get_attribute("name") or ""
                            input_id = await input_elem.get_attribute("id") or ""
                            placeholder = (
                                await input_elem.get_attribute("placeholder") or ""
                            )

                            # Generate test data based on input type
                            test_value = self._generate_test_data(
                                input_type, input_name, placeholder
                            )

                            # Click on the input
                            await input_elem.click()
                            await page.wait_for_timeout(100)

                            # Record click event
                            self.events.append(
                                ScoutEvent(
                                    "click",
                                    current_url,
                                    {
                                        "selector": f"#{input_id}"
                                        if input_id
                                        else f"input[name='{input_name}']",
                                        "element_type": "input",
                                        "input_type": input_type,
                                    },
                                )
                            )
                            self.events_captured += 1

                            # Type test data
                            await input_elem.fill(test_value)
                            await page.wait_for_timeout(200)

                            # Record type event
                            self.events.append(
                                ScoutEvent(
                                    "type",
                                    current_url,
                                    {
                                        "selector": f"#{input_id}"
                                        if input_id
                                        else f"input[name='{input_name}']",
                                        "value": test_value,
                                        "input_type": input_type,
                                        "input_name": input_name,
                                    },
                                )
                            )
                            self.events_captured += 1

                        except Exception as e:
                            logger.debug(f"Error interacting with input: {e}")

                    # Find and click buttons within the form
                    buttons = await form.query_selector_all(
                        "button[type='submit'], input[type='submit'], button:not([type='button'])"
                    )
                    for button in buttons[:1]:  # Only click first submit button
                        try:
                            button_text = (
                                await button.text_content()
                                or await button.get_attribute("value")
                                or "Submit"
                            )
                            button_selector = await self._get_element_selector(button)

                            # Record button click attempt
                            self.events.append(
                                ScoutEvent(
                                    "click",
                                    current_url,
                                    {
                                        "selector": button_selector,
                                        "element_type": "button",
                                        "text": button_text.strip(),
                                        "action": "form_submit",
                                    },
                                )
                            )
                            self.events_captured += 1

                            # Actually click the button
                            await button.click()
                            await page.wait_for_timeout(500)

                            # Check if navigation occurred
                            new_url = page.url
                            if new_url != current_url:
                                self.events.append(
                                    ScoutEvent(
                                        "navigation",
                                        current_url,
                                        {
                                            "from": current_url,
                                            "to": new_url,
                                            "trigger": "form_submit",
                                        },
                                    )
                                )
                                self.events_captured += 1
                                # Update current URL
                                current_url = new_url

                        except Exception as e:
                            logger.debug(f"Error clicking form button: {e}")

                except Exception as e:
                    logger.debug(f"Error processing form: {e}")

            # Find and click regular buttons (not in forms)
            standalone_buttons = await page.query_selector_all(
                "button:not(form button), a.button, [role='button']"
            )
            for button in standalone_buttons[:5]:  # Limit to 5 buttons
                try:
                    button_text = await button.text_content() or ""
                    button_selector = await self._get_element_selector(button)

                    # Record button discovery
                    self.events.append(
                        ScoutEvent(
                            "element_discovered",
                            current_url,
                            {
                                "selector": button_selector,
                                "element_type": "button",
                                "text": button_text.strip()[:50],
                            },
                        )
                    )
                    self.events_captured += 1

                except Exception as e:
                    logger.debug(f"Error recording button: {e}")

            # Hover over some elements to trigger tooltips/menus
            hover_targets = await page.query_selector_all(
                "button, a, [role='button'], .dropdown, .menu"
            )
            for target in hover_targets[:3]:  # Limit to first 3
                try:
                    await target.hover()
                    await page.wait_for_timeout(200)

                    # Check if any new elements appeared
                    new_elements = await page.evaluate(
                        """
                        () => {
                            const tooltips = document.querySelectorAll('[role="tooltip"], .tooltip, .popover');
                            const menus = document.querySelectorAll('[role="menu"], .dropdown-menu:not(.hidden)');
                            return {
                                tooltips: tooltips.length,
                                menus: menus.length
                            };
                        }
                    """
                    )

                    if new_elements["tooltips"] > 0 or new_elements["menus"] > 0:
                        self.events.append(
                            ScoutEvent(
                                "interaction_triggered",
                                page.url,
                                {"action": "hover", "triggered": new_elements},
                            )
                        )
                        self.events_captured += 1
                except Exception:
                    pass

            # Try scrolling to load lazy content
            await page.evaluate("window.scrollTo(0, document.body.scrollHeight / 2)")
            await page.wait_for_timeout(500)
            await page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
            await page.wait_for_timeout(500)
            await page.evaluate("window.scrollTo(0, 0)")

        except Exception as e:
            logger.warning(f"Error simulating interactions: {e}")

    def _generate_test_data(
        self, input_type: str, input_name: str, placeholder: str
    ) -> str:
        """Generate appropriate test data based on input type and name."""
        input_name_lower = input_name.lower()
        placeholder_lower = placeholder.lower()

        # Email inputs
        if (
            input_type == "email"
            or "email" in input_name_lower
            or "email" in placeholder_lower
        ):
            return "test@example.com"

        # Password inputs
        if input_type == "password" or "password" in input_name_lower:
            return "TestPassword123!"

        # Phone inputs
        if (
            "phone" in input_name_lower
            or "tel" in input_name_lower
            or "phone" in placeholder_lower
        ):
            return "+1234567890"

        # Name inputs
        if "name" in input_name_lower or "name" in placeholder_lower:
            if "first" in input_name_lower:
                return "John"
            elif "last" in input_name_lower:
                return "Doe"
            else:
                return "John Doe"

        # Address inputs
        if "address" in input_name_lower or "street" in input_name_lower:
            return "123 Test Street"

        # City inputs
        if "city" in input_name_lower:
            return "Test City"

        # Zip/Postal code
        if "zip" in input_name_lower or "postal" in input_name_lower:
            return "12345"

        # Default text
        return "Test input value"

    async def _get_element_selector(self, element: Any) -> str:
        """Get a reliable selector for an element."""
        try:
            # Try to get ID first
            elem_id = await element.get_attribute("id")
            if elem_id:
                return f"#{elem_id}"

            # Try data-testid
            test_id = await element.get_attribute("data-testid")
            if test_id:
                return f"[data-testid='{test_id}']"

            # Try name attribute
            name = await element.get_attribute("name")
            if name:
                tag_name1: str = await element.evaluate(
                    "el => el.tagName.toLowerCase()"
                )
                return f"{tag_name1}[name='{name}']"

            # Try class
            class_name = await element.get_attribute("class")
            if class_name:
                # Use first meaningful class
                classes = class_name.split()
                if classes:
                    tag_name2: str = await element.evaluate(
                        "el => el.tagName.toLowerCase()"
                    )
                    return f"{tag_name2}.{classes[0]}"

            # Fallback to tag name
            tag_name3: str = await element.evaluate("el => el.tagName.toLowerCase()")
            return tag_name3

        except Exception as e:
            logger.debug(f"Error getting element selector: {e}")
            return "unknown"

    async def run(self) -> str:
        """Run the scout and return S3 URL of the event log."""
        logger.info(f"Starting scout run for {self.entry_url}")

        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            context = await browser.new_context(
                viewport={"width": 1280, "height": 720},
                user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            )

            try:
                page = await context.new_page()

                # Start from entry URL
                await page.goto(
                    self.entry_url, wait_until="domcontentloaded", timeout=30000
                )
                await page.wait_for_timeout(2000)  # Let initial content load

                # Begin exploration
                await self._explore_page(page)

                # Save event log to S3
                log_url = await self._save_event_log()

                logger.info(
                    f"Scout run completed. Discovered {self.pages_discovered} pages, captured {self.events_captured} events"
                )
                return log_url

            finally:
                await browser.close()

    async def run_with_page(self, page: Page) -> str:
        """Run the scout with an existing page instance from a runner."""
        logger.info(f"Starting scout run for {self.entry_url} with provided page")

        try:
            # Navigate to entry URL
            await page.goto(
                self.entry_url, wait_until="domcontentloaded", timeout=30000
            )
            await page.wait_for_timeout(2000)  # Let initial content load

            # Begin exploration
            await self._explore_page(page)

            # Save event log to S3
            log_url = await self._save_event_log()

            logger.info(
                f"Scout run completed. Discovered {self.pages_discovered} pages, captured {self.events_captured} events"
            )
            return log_url

        except Exception as e:
            logger.error(f"Scout run failed: {e}")
            raise

    async def _save_event_log(self) -> str:
        """Save event log to S3 and return URL."""
        try:
            # Convert events to NDJSON
            ndjson_lines = [json.dumps(event.to_dict()) for event in self.events]
            ndjson_content = "\n".join(ndjson_lines)

            # Compress
            compressed = gzip.compress(ndjson_content.encode("utf-8"))

            # Upload to S3
            session_id = str(uuid.uuid4())
            key = f"scout-logs/{session_id}.ndjson.gz"

            # Use boto3 client
            import boto3

            s3_client = boto3.client(
                "s3",
                region_name=settings.AWS_REGION or "us-east-1",
                aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
                aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
            )

            bucket_name = settings.S3_BUCKET or "keystone-runs-dev"
            s3_client.put_object(
                Bucket=bucket_name,
                Key=key,
                Body=compressed,
                ContentType="application/x-gzip",
            )

            # Return signed URL instead of direct URL
            # Direct S3 URLs often require authentication
            from backend.app.utils.artifact_storage import get_signed_url

            signed_url = get_signed_url(key, expires_in=86400)  # 24 hours
            if signed_url:
                return str(signed_url)
            else:
                # Fallback to direct URL if signed URL generation fails
                return str(get_s3_url(bucket_name, key))

        except Exception as e:
            logger.error(f"Failed to save event log: {e}")
            raise
