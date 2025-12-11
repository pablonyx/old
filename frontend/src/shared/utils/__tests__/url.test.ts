import { validateTestUrl } from '../url';

describe('validateTestUrl', () => {
  describe('valid URLs', () => {
    const validUrls = [
      'https://example.com',
      'http://example.com',
      'https://app.example.com',
      'https://example.com/path',
      'https://example.com:443',
      'https://api.example.com/v1/users',
    ];

    validUrls.forEach((url) => {
      it(`should accept ${url}`, () => {
        const result = validateTestUrl(url);
        expect(result.isValid).toBe(true);
        expect(result.error).toBeUndefined();
      });
    });
  });

  describe('invalid URLs - localhost', () => {
    const localhostUrls = [
      'http://localhost',
      'https://localhost',
      'http://localhost:3000',
      'http://127.0.0.1',
      'https://127.0.0.1:8080',
      'http://[::1]',
      'localhost:3000',
    ];

    localhostUrls.forEach((url) => {
      it(`should reject ${url}`, () => {
        const result = validateTestUrl(url);
        expect(result.isValid).toBe(false);
        expect(result.error).toBe('localhost URLs are not allowed for testing');
      });
    });
  });

  describe('invalid URLs - private IPs', () => {
    const privateIps = [
      'http://10.0.0.1',
      'https://10.255.255.255',
      'http://172.16.0.1',
      'http://172.31.255.255',
      'http://192.168.0.1',
      'https://192.168.1.100:8080',
    ];

    privateIps.forEach((url) => {
      it(`should reject ${url}`, () => {
        const result = validateTestUrl(url);
        expect(result.isValid).toBe(false);
        expect(result.error).toBe('Private IP addresses are not allowed for testing');
      });
    });
  });

  describe('invalid URLs - local domains', () => {
    const localDomains = [
      'http://myapp.local',
      'https://test.local',
      'http://dev.local:3000',
    ];

    localDomains.forEach((url) => {
      it(`should reject ${url}`, () => {
        const result = validateTestUrl(url);
        expect(result.isValid).toBe(false);
        expect(result.error).toBe('Local development domains (.local) are not allowed for testing');
      });
    });
  });

  describe('invalid URLs - development ports', () => {
    const devPortUrls = [
      'http://example.com:3000',
      'https://app.com:3001',
      'http://test.com:4200',
      'https://api.com:5000',
      'http://demo.com:5173',
      'https://web.com:8000',
      'http://site.com:8080',
      'https://app.com:8888',
      'http://test.com:9000',
    ];

    devPortUrls.forEach((url) => {
      const port = url.match(/:(\d+)/)?.[1];
      it(`should reject ${url}`, () => {
        const result = validateTestUrl(url);
        expect(result.isValid).toBe(false);
        expect(result.error).toBe(`Port ${port} is commonly used for local development and not allowed`);
      });
    });
  });

  describe('invalid URLs - protocols', () => {
    it('should reject file:// URLs', () => {
      const result = validateTestUrl('file:///home/user/test.html');
      expect(result.isValid).toBe(false);
      expect(result.error).toBe('File URLs are not allowed for testing');
    });

    it('should reject ftp:// URLs', () => {
      const result = validateTestUrl('ftp://example.com');
      expect(result.isValid).toBe(false);
      expect(result.error).toBe('Only HTTP and HTTPS URLs are allowed');
    });
  });

  describe('invalid URLs - malformed', () => {
    const malformedUrls = [
      'not a url',
      'http://',
      'https://',
      '://example.com',
      'example com',
    ];

    malformedUrls.forEach((url) => {
      it(`should reject malformed URL: ${url}`, () => {
        const result = validateTestUrl(url);
        expect(result.isValid).toBe(false);
        expect(result.error).toBeDefined();
      });
    });
  });
});
