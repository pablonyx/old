/**
 * E2E Shopping Cart Golden Test
 *
 * This test demonstrates a complete shopping cart flow including:
 * - Product search
 * - Adding items to cart
 * - Cart management
 * - Checkout process
 * - Order confirmation
 *
 * Run with: ./test-runner.mjs examples/e2e-shoppingCart.yaml
 */

// TypeScript version showing the test structure
// The actual test should be written in YAML format

import type { CommandPayload } from "../core/protocol.js";

const shoppingCartTest: CommandPayload[] = [
  // 1. Navigate to the store
  {
    id: "step-1",
    verb: "GOTO",
    args: {
      url: "https://demo.opencart.com",
      waitUntil: "networkidle",
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Navigate to OpenCart Demo Store",
    },
  },

  // 2. Verify homepage loaded
  {
    id: "step-2",
    verb: "PAGE_CHECK",
    args: {
      checks: {
        title: {
          contains: "Shop"
        },
        status: 200
      }
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Verify homepage loaded"
    }
  },

  // 3. Search for a product
  {
    id: "step-3",
    verb: "TYPE",
    args: {
      targetDescription: "Search input field in header",
      text: "laptop",
      clearFirst: true
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Search for laptops"
    }
  },

  // 4. Submit search
  {
    id: "step-4",
    verb: "CLICK",
    args: {
      targetDescription: "Search button or search icon",
      waitForNavigation: true
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Submit search"
    }
  },

  // 5. Wait for search results
  {
    id: "step-5",
    verb: "WAIT",
    args: {
      for: "element",
      selector: "[data-testid='search-results']",
      state: "visible",
      timeout: 10000
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Wait for search results"
    }
  },

  // 6. Verify search results
  {
    id: "step-6",
    verb: "AI_ASSERTION",
    args: {
      assertion: "Search results for 'laptop' are displayed with at least 3 products visible"
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Verify search results"
    }
  },

  // 7. Store first product name
  {
    id: "step-7",
    verb: "STORE",
    args: {
      variableName: "PRODUCT_NAME",
      extractionMethod: "javascript",
      javascriptCode: "document.querySelector('[data-testid=\"product-card\"] .product-name')?.textContent || 'Unknown Product'",
      transformation: "trim"
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Store first product name"
    }
  },

  // 8. Store product price
  {
    id: "step-8",
    verb: "STORE",
    args: {
      variableName: "PRODUCT_PRICE",
      extractionMethod: "javascript",
      javascriptCode: "document.querySelector('[data-testid=\"product-card\"] .price')?.textContent || '$0.00'",
      transformation: "trim"
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Store product price"
    }
  },

  // 9. Click on first product
  {
    id: "step-9",
    verb: "CLICK",
    args: {
      targetDescription: "First product card or product image",
      waitForNavigation: true
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Click on first product"
    }
  },

  // 10. Wait for product page
  {
    id: "step-10",
    verb: "WAIT",
    args: {
      for: "element",
      selector: "[data-testid='add-to-cart-button']",
      state: "visible",
      timeout: 5000
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Wait for product details page"
    }
  },

  // 11. Select quantity
  {
    id: "step-11",
    verb: "SELECT",
    args: {
      targetDescription: "Quantity dropdown",
      selectionMethod: "value",
      value: "2"
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Select quantity: 2"
    }
  },

  // 12. Add to cart
  {
    id: "step-12",
    verb: "CLICK",
    args: {
      targetDescription: "Add to Cart button",
      force: false
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Add product to cart"
    }
  },

  // 13. Wait for cart update
  {
    id: "step-13",
    verb: "WAIT",
    args: {
      for: "time",
      milliseconds: 1000
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Wait for cart to update"
    }
  },

  // 14. Verify cart badge
  {
    id: "step-14",
    verb: "ELEMENT_CHECK",
    args: {
      targetDescription: "Cart icon badge showing item count",
      checks: {
        visible: true,
        text: "2"
      }
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Verify cart shows 2 items"
    }
  },

  // 15. Go to cart
  {
    id: "step-15",
    verb: "CLICK",
    args: {
      targetDescription: "Shopping cart icon in header",
      waitForNavigation: true
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Go to shopping cart"
    }
  },

  // 16. Verify cart contents
  {
    id: "step-16",
    verb: "AI_ASSERTION",
    args: {
      assertion: "Shopping cart shows {{PRODUCT_NAME}} with quantity 2 and the total price is calculated correctly"
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Verify cart contents"
    }
  },

  // 17. Update quantity
  {
    id: "step-17",
    verb: "TYPE",
    args: {
      targetDescription: "Quantity input for {{PRODUCT_NAME}}",
      text: "3",
      clearFirst: true
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Change quantity to 3"
    }
  },

  // 18. Update cart
  {
    id: "step-18",
    verb: "CLICK",
    args: {
      targetDescription: "Update cart button",
      force: false
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Update cart"
    }
  },

  // 19. Store cart total
  {
    id: "step-19",
    verb: "STORE",
    args: {
      variableName: "CART_TOTAL",
      extractionMethod: "javascript",
      javascriptCode: "document.querySelector('.cart-total, .order-total, [data-testid=\"cart-total\"]')?.textContent || '$0.00'"
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Store cart total"
    }
  },

  // 20. Proceed to checkout
  {
    id: "step-20",
    verb: "CLICK",
    args: {
      targetDescription: "Proceed to Checkout button",
      waitForNavigation: true
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Proceed to checkout"
    }
  },

  // 21. Fill shipping info
  {
    id: "step-21",
    verb: "TYPE",
    args: {
      targetDescription: "First name field",
      text: "Test",
      clearFirst: true
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Enter first name"
    }
  },

  {
    id: "step-22",
    verb: "TYPE",
    args: {
      targetDescription: "Last name field",
      text: "User",
      clearFirst: true
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Enter last name"
    }
  },

  {
    id: "step-23",
    verb: "TYPE",
    args: {
      targetDescription: "Email field",
      text: "test@example.com",
      clearFirst: true
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Enter email"
    }
  },

  {
    id: "step-24",
    verb: "TYPE",
    args: {
      targetDescription: "Address field",
      text: "123 Test Street",
      clearFirst: true
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Enter address"
    }
  },

  {
    id: "step-25",
    verb: "TYPE",
    args: {
      targetDescription: "City field",
      text: "Test City",
      clearFirst: true
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Enter city"
    }
  },

  {
    id: "step-26",
    verb: "SELECT",
    args: {
      targetDescription: "State/Province dropdown",
      selectionMethod: "text",
      value: "California"
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Select state"
    }
  },

  {
    id: "step-27",
    verb: "TYPE",
    args: {
      targetDescription: "Zip/Postal code field",
      text: "90210",
      clearFirst: true
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Enter zip code"
    }
  },

  // 22. Select shipping method
  {
    id: "step-28",
    verb: "CLICK",
    args: {
      targetDescription: "Standard shipping option radio button"
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Select standard shipping"
    }
  },

  // 23. Continue to payment
  {
    id: "step-29",
    verb: "CLICK",
    args: {
      targetDescription: "Continue to Payment button",
      waitForNavigation: true
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Continue to payment"
    }
  },

  // 24. Enter payment info (test card)
  {
    id: "step-30",
    verb: "TYPE",
    args: {
      targetDescription: "Card number field",
      text: "4242424242424242",
      clearFirst: true,
      delay: 50
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Enter test card number"
    }
  },

  {
    id: "step-31",
    verb: "TYPE",
    args: {
      targetDescription: "Expiry date field",
      text: "12/25",
      clearFirst: true
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Enter expiry date"
    }
  },

  {
    id: "step-32",
    verb: "TYPE",
    args: {
      targetDescription: "CVV/Security code field",
      text: "123",
      clearFirst: true
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Enter CVV"
    }
  },

  // 25. Review order
  {
    id: "step-33",
    verb: "AI_ASSERTION",
    args: {
      assertion: "Order summary shows 3 units of {{PRODUCT_NAME}} with total matching {{CART_TOTAL}}"
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Verify order summary"
    }
  },

  // 26. Place order
  {
    id: "step-34",
    verb: "CLICK",
    args: {
      targetDescription: "Place Order or Complete Purchase button",
      waitForNavigation: true
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Place order"
    }
  },

  // 27. Wait for confirmation
  {
    id: "step-35",
    verb: "WAIT",
    args: {
      for: "url",
      urlPattern: ".*/(confirmation|success|thank-you).*",
      timeout: 15000
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Wait for order confirmation"
    }
  },

  // 28. Store order number
  {
    id: "step-36",
    verb: "STORE",
    args: {
      variableName: "ORDER_NUMBER",
      extractionMethod: "javascript",
      javascriptCode: "document.querySelector('.order-number, [data-testid=\"order-number\"]')?.textContent?.match(/\\d+/)?.[0] || 'N/A'"
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Store order number"
    }
  },

  // 29. Verify order confirmation
  {
    id: "step-37",
    verb: "AI_ASSERTION",
    args: {
      assertion: "Order confirmation page shows success message with order number {{ORDER_NUMBER}} and includes {{PRODUCT_NAME}}"
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Verify order confirmation"
    }
  },

  // 30. Test retry mechanism (optional)
  {
    id: "step-38",
    verb: "CLICK",
    args: {
      targetDescription: "Non-existent element to trigger retry",
      timeout: 2000
    },
    targetTab: 0,
    meta: {
      userVisibleTitle: "Test error handling"
    }
  },

  {
    id: "step-39",
    verb: "RETRY_STEP",
    args: {},
    targetTab: 0,
    meta: {
      userVisibleTitle: "Retry failed step (demonstrates self-healing)"
    }
  }
];

// Export for reference
export default shoppingCartTest;
