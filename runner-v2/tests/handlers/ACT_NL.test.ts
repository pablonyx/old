import { describe, it, expect, vi, beforeEach } from "vitest";
import { ActNlHandler } from "../../handlers/ACT_NL.js";
import type { CommandPayload } from "../../core/protocol.js";

describe("ACT_NL Handler", () => {
  let handler: ActNlHandler;
  let mockPage: any;
  let mockContext: any;
  let mockElement: any;

  beforeEach(() => {
    handler = new ActNlHandler();

    // Mock element
    mockElement = {
      isVisible: vi.fn().mockResolvedValue(true),
      isEnabled: vi.fn().mockResolvedValue(true),
      click: vi.fn().mockResolvedValue(undefined),
      hover: vi.fn().mockResolvedValue(undefined),
      type: vi.fn().mockResolvedValue(undefined),
      press: vi.fn().mockResolvedValue(undefined),
      selectOption: vi.fn().mockResolvedValue(undefined),
      evaluate: vi.fn().mockResolvedValue("button"),
    };

    // Mock page
    mockPage = {
      $: vi.fn().mockResolvedValue(mockElement),
      url: vi.fn().mockReturnValue("https://example.com"),
      waitForTimeout: vi.fn().mockResolvedValue(undefined),
    };

    // Mock context
    mockContext = {
      page: mockPage,
      logger: {
        info: vi.fn(),
        debug: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      },
      locateElement: vi.fn().mockImplementation(async (description, options) => {
        // Return a valid selector for successful tests
        return "#submit-button";
      }),
      waitDomSettle: vi.fn().mockResolvedValue(undefined),
      elementCache: {
        set: vi.fn(),
      },
      stepRepo: {
        append: vi.fn().mockResolvedValue(undefined),
      },
    };
  });

  describe("click actions", () => {
    it("should handle simple click description", async () => {
      const cmd: CommandPayload = {
        id: "test-1",
        verb: "ACT_NL",
        args: {
          description: "click the submit button",
        },
        targetTab: 0,
      };

      const result = await handler.execute(cmd, mockContext);

      if (result.status === "error") {
        console.error("Test 'should handle simple click description' failed with error:", result.error);
      }

      expect(result.status).toBe("passed");
      expect(mockContext.locateElement).toHaveBeenCalledWith(
        "click the submit button",
        expect.objectContaining({
          requireInteractive: true,
          requireVisible: true,
          contextKeywords: expect.any(Array),
        })
      );
      expect(mockElement.click).toHaveBeenCalled();
    });

    it("should handle click with vision enabled", async () => {
      const cmd: CommandPayload = {
        id: "test-2",
        verb: "ACT_NL",
        args: {
          description: "press the green button",
          useVision: true,
        },
        targetTab: 0,
      };

      const result = await handler.execute(cmd, mockContext);

      expect(result.status).toBe("passed");
      expect(mockContext.locateElement).toHaveBeenCalledWith(
        "press the green button",
        expect.objectContaining({
          requireInteractive: true,
          requireVisible: true,
          contextKeywords: expect.any(Array),
        })
      );
    });

    it("should retry on failure", async () => {
      mockContext.locateElement
        .mockResolvedValueOnce("NOT_FOUND")
        .mockResolvedValueOnce("NOT_FOUND")
        .mockResolvedValueOnce("#button");

      const cmd: CommandPayload = {
        id: "test-3",
        verb: "ACT_NL",
        args: {
          description: "tap on continue",
          maxAttempts: 3,
        },
        targetTab: 0,
      };

      const result = await handler.execute(cmd, mockContext);

      expect(result.status).toBe("passed");
      expect(mockContext.locateElement).toHaveBeenCalledTimes(3);
      expect(mockPage.waitForTimeout).toHaveBeenCalledTimes(2);
    });
  });

  describe("type actions", () => {
    it("should handle type with quoted text", async () => {
      const cmd: CommandPayload = {
        id: "test-4",
        verb: "ACT_NL",
        args: {
          description: 'type "john.doe@example.com" in the email field',
        },
        targetTab: 0,
      };

      const result = await handler.execute(cmd, mockContext);

      expect(result.status).toBe("passed");
      expect(mockElement.click).toHaveBeenCalled();
      expect(mockElement.press).toHaveBeenCalledWith("Control+A");
      expect(mockElement.press).toHaveBeenCalledWith("Delete");
      expect(mockElement.type).toHaveBeenCalledWith("john.doe@example.com");
    });

    it("should handle type without quotes", async () => {
      const cmd: CommandPayload = {
        id: "test-5",
        verb: "ACT_NL",
        args: {
          description: "enter hello world in the message box",
        },
        targetTab: 0,
      };

      const result = await handler.execute(cmd, mockContext);

      expect(result.status).toBe("passed");
      expect(mockElement.type).toHaveBeenCalledWith("hello world");
    });

    it("should handle fill patterns", async () => {
      const cmd: CommandPayload = {
        id: "test-6",
        verb: "ACT_NL",
        args: {
          description: "fill in test123 into the username field",
        },
        targetTab: 0,
      };

      const result = await handler.execute(cmd, mockContext);

      expect(result.status).toBe("passed");
      expect(mockElement.type).toHaveBeenCalledWith("test123");
    });
  });

  describe("select actions", () => {
    beforeEach(() => {
      mockElement.evaluate.mockResolvedValue("select");
    });

    it("should handle select with quoted option", async () => {
      const cmd: CommandPayload = {
        id: "test-7",
        verb: "ACT_NL",
        args: {
          description: 'select "United States" from the country dropdown',
        },
        targetTab: 0,
      };

      const result = await handler.execute(cmd, mockContext);

      expect(result.status).toBe("passed");
      expect(mockElement.selectOption).toHaveBeenCalledWith({ label: "United States" });
    });

    it("should fallback to value if label fails", async () => {
      mockElement.selectOption.mockRejectedValueOnce(new Error("No matching label"));

      const cmd: CommandPayload = {
        id: "test-8",
        verb: "ACT_NL",
        args: {
          description: "choose Premium from the plan selector",
        },
        targetTab: 0,
      };

      const result = await handler.execute(cmd, mockContext);

      expect(result.status).toBe("passed");
      expect(mockElement.selectOption).toHaveBeenCalledTimes(2);
      expect(mockElement.selectOption).toHaveBeenLastCalledWith("Premium");
    });
  });

  describe("hover actions", () => {
    it("should handle hover descriptions", async () => {
      const cmd: CommandPayload = {
        id: "test-9",
        verb: "ACT_NL",
        args: {
          description: "hover over the help icon",
        },
        targetTab: 0,
      };

      const result = await handler.execute(cmd, mockContext);

      expect(result.status).toBe("passed");
      expect(mockElement.hover).toHaveBeenCalled();
      expect(mockPage.waitForTimeout).toHaveBeenCalledWith(100);
    });
  });

  describe("error handling", () => {
    it("should handle element not found", async () => {
      mockContext.locateElement.mockResolvedValue("NOT_FOUND");

      const cmd: CommandPayload = {
        id: "test-10",
        verb: "ACT_NL",
        args: {
          description: "click the non-existent button",
          maxAttempts: 1,
        },
        targetTab: 0,
      };

      const result = await handler.execute(cmd, mockContext);

      expect(result.status).toBe("error");
      expect(result.error).toContain("Could not find element matching");
    });

    it("should handle disabled elements", async () => {
      mockElement.isEnabled.mockResolvedValue(false);

      const cmd: CommandPayload = {
        id: "test-11",
        verb: "ACT_NL",
        args: {
          description: "click the disabled button",
        },
        targetTab: 0,
      };

      const result = await handler.execute(cmd, mockContext);

      expect(result.status).toBe("error");
      expect(result.error).toBe("Element is not enabled");
    });

    it("should handle invisible elements", async () => {
      mockElement.isVisible.mockResolvedValue(false);

      const cmd: CommandPayload = {
        id: "test-12",
        verb: "ACT_NL",
        args: {
          description: "click the hidden element",
        },
        targetTab: 0,
      };

      const result = await handler.execute(cmd, mockContext);

      expect(result.status).toBe("error");
      expect(result.error).toBe("Element is not visible");
    });

    it("should handle type without determinable text", async () => {
      // For this test, mock the page to return an element when queried
      // This will allow us to reach the type action logic
      mockPage.$ = vi.fn().mockResolvedValue(mockElement);

      const cmd: CommandPayload = {
        id: "test-13",
        verb: "ACT_NL",
        args: {
          description: "type something in the field",
        },
        targetTab: 0,
      };

      const result = await handler.execute(cmd, mockContext);

      expect(result.status).toBe("error");
      expect(result.error).toContain("Could not determine what text to type from description");

      // Reset mock
      mockPage.$ = vi.fn().mockResolvedValue(mockElement);
    });
  });

  describe("caching", () => {
    it("should cache successful element locations", async () => {
      const cmd: CommandPayload = {
        id: "test-14",
        verb: "ACT_NL",
        args: {
          description: "click the login button",
        },
        targetTab: 0,
      };

      const result = await handler.execute(cmd, mockContext);

      expect(result.status).toBe("passed");
      expect(mockContext.elementCache.set).toHaveBeenCalledWith(
        "https://example.com:NL:click the login button",
        expect.objectContaining({
          selector: "#submit-button",
          confidence: 0.9,
          metadata: expect.objectContaining({
            verb: "ACT_NL",
            actionType: "click",
            description: "click the login button",
          }),
        })
      );
    });
  });

  describe("keyword extraction", () => {
    it("should extract meaningful keywords", async () => {
      const cmd: CommandPayload = {
        id: "test-15",
        verb: "ACT_NL",
        args: {
          description: "click on the blue submit button",
        },
        targetTab: 0,
      };

      await handler.execute(cmd, mockContext);

      const call = mockContext.locateElement.mock.calls[0];
      const keywords = call[1].contextKeywords;

      expect(keywords).toContain("blue");
      expect(keywords).toContain("submit");
      expect(keywords).toContain("button");
      expect(keywords).not.toContain("click");
      expect(keywords).not.toContain("on");
      expect(keywords).not.toContain("the");
    });
  });
});
