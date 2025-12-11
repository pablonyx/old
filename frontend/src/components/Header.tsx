'use client';

import Image from 'next/image';
import React from 'react';

export default function Header() {
  return (
    <div className="bg-gray-800 flex items-center justify-between h-full px-6">
      {/* Logo */}
      <div className="flex">
        <svg
          preserveAspectRatio="xMidYMid meet"
          viewBox="0 0 175 187"
          fill="rgb(255, 255, 255)"
          xmlns="http://www.w3.org/2000/svg"
          className="w-8 h-6 pl-2 cursor-pointer"
        >
          <path
            d="M82.3367 54.761C103.861 54.761 121.307 72.207 121.307 93.7295C121.307 115.249 103.861 132.695 82.3367 132.695C60.8163 132.695 43.3684 115.249 43.3684 93.7295C43.3684 72.2066 60.8163 54.761 82.3367 54.761Z"
            fill="rgb(255, 255, 255)"
          ></path>
          <path
            d="M82.337 12.0471C72.1094 12.0471 62.35 14.012 53.3161 17.4446C55.2896 19.4489 56.9217 21.7819 58.1749 24.3407C65.7609 21.7008 73.8729 20.1982 82.3412 20.1982C123.112 20.1982 156.278 53.3746 156.278 94.1371C156.278 134.899 123.112 168.082 82.337 168.082C41.5704 168.082 8.40263 134.903 8.40263 94.1412C8.40263 80.4087 12.2337 67.5872 18.7793 56.5554C16.536 54.8382 14.558 52.7791 12.9739 50.4331C4.95686 63.1052 0.24707 78.0667 0.24707 94.1412C0.24707 139.407 37.0707 176.236 82.337 176.236C127.607 176.236 164.435 139.408 164.435 94.1412C164.435 48.8752 127.607 12.0471 82.337 12.0471Z"
            fill="rgb(255, 255, 255)"
          ></path>
          <path
            d="M34.6747 19.7201C43.9671 19.7201 51.4983 27.2513 51.4983 36.5437C51.4983 45.8361 43.9671 53.3674 34.6747 53.3674C25.3845 53.3674 17.8511 45.8361 17.8511 36.5437C17.8511 27.2513 25.3845 19.7201 34.6747 19.7201Z"
            fill="rgb(255, 255, 255)"
          ></path>
        </svg>
      </div>

      {/* Search Bar */}
      <div className="absolute left-1/2 top-1/2 transform -translate-x-1/2 -translate-y-1/2 text-sm text-gray-100">
        <button className="bg-gray-700 w-40 lg:w-96 h-7 rounded overflow-hidden text-center align-middle inline-block pl-3.5 pr-5 cursor-pointer">
          <span className="flex h-full items-center justify-between overflow-visible">
            <span className="flex h-full items-center overflow-hidden text-white">
              <div className="flex items-center">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="w-4 h-4"
                >
                  <path d="M10 10m-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0" fill="none" stroke="#ffffff"></path>
                  <path d="M21 21l-6 -6" fill="none" stroke="#ffffff"></path>
                </svg>
                Search
              </div>
            </span>
            <span className="flex items-center m-1 text-gray-200">
              <kbd className="flex items-center h-5 px-2 border-2 border-zinc-200 border-solid rounded">
                <span>⌘</span>
                <span className="ml-1 text-xs">K</span>
              </kbd>
            </span>
          </span>
        </button>
      </div>

      {/* Right Side Buttons */}
      <div className="flex items-center justify-center">
        <div className="flex items-center gap-1">
          <button className="text-white cursor-pointer text-sm font-semibold px-5 text-center align-middle inline-block w-auto h-9 rounded-lg overflow-hidden">
            <span className="flex h-full items-center justify-center overflow-visible">
              <span className="flex h-full items-center overflow-hidden">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="w-5 h-5"
                >
                  <path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0" fill="none" stroke="#ffffff"></path>
                  <path d="M9 12h6" fill="none" stroke="#ffffff"></path>
                  <path d="M12 9v6" fill="none" stroke="#ffffff"></path>
                </svg>
                <span className="pl-1 text-xs font-medium"> New</span>
              </span>
            </span>
          </button>
          <button className="text-white cursor-pointer text-sm font-semibold px-5 text-center align-middle inline-block w-auto h-9 rounded-lg overflow-hidden">
            <span className="flex h-full items-center justify-center overflow-visible">
              <span className="flex h-full items-center overflow-hidden">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="w-5 h-5"
                >
                  <path d="M7 4v16l13 -8z" fill="none" stroke="#ffffff"></path>
                </svg>
                <span className="pl-1 text-xs font-medium"> Run tests</span>
              </span>
            </span>
          </button>

          {/* Theme Toggle - just UI, no actual functionality */}
          <div className="relative text-neutral-400 cursor-pointer">
            <label className="flex">
              <div className="bg-gray-200 flex items-center relative w-10 h-5 min-w-[2.38rem] rounded-full overflow-hidden border-l-zinc-200 border-r-zinc-200 border-t-zinc-200 order-1">
                <span className="bg-white absolute bottom-[0.13rem] left-[0.13rem] right-[1.50rem] top-[0.13rem] z-[1] flex w-3.5 h-3.5 rounded-full text-yellow-500">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="rgb(234, 179, 8)"
                    stroke="none"
                    className="w-3.5 h-3.5 m-auto"
                  >
                    <path
                      d="M12 19a1 1 0 0 1 .993 .883l.007 .117v1a1 1 0 0 1 -1.993 .117l-.007 -.117v-1a1 1 0 0 1 1 -1z"
                      fill="rgb(234, 179, 8)"
                    ></path>
                    <path
                      d="M18.313 16.91l.094 .083l.7 .7a1 1 0 0 1 -1.32 1.497l-.094 -.083l-.7 -.7a1 1 0 0 1 1.218 -1.567l.102 .07z"
                      fill="rgb(234, 179, 8)"
                    ></path>
                    <path
                      d="M7.007 16.993a1 1 0 0 1 .083 1.32l-.083 .094l-.7 .7a1 1 0 0 1 -1.497 -1.32l.083 -.094l.7 -.7a1 1 0 0 1 1.414 0z"
                      fill="rgb(234, 179, 8)"
                    ></path>
                    <path
                      d="M4 11a1 1 0 0 1 .117 1.993l-.117 .007h-1a1 1 0 0 1 -.117 -1.993l.117 -.007h1z"
                      fill="rgb(234, 179, 8)"
                    ></path>
                    <path
                      d="M21 11a1 1 0 0 1 .117 1.993l-.117 .007h-1a1 1 0 0 1 -.117 -1.993l.117 -.007h1z"
                      fill="rgb(234, 179, 8)"
                    ></path>
                    <path
                      d="M6.213 4.81l.094 .083l.7 .7a1 1 0 0 1 -1.32 1.497l-.094 -.083l-.7 -.7a1 1 0 0 1 1.217 -1.567l.102 .07z"
                      fill="rgb(234, 179, 8)"
                    ></path>
                    <path
                      d="M19.107 4.893a1 1 0 0 1 .083 1.32l-.083 .094l-.7 .7a1 1 0 0 1 -1.497 -1.32l.083 -.094l.7 -.7a1 1 0 0 1 1.414 0z"
                      fill="rgb(234, 179, 8)"
                    ></path>
                    <path
                      d="M12 2a1 1 0 0 1 .993 .883l.007 .117v1a1 1 0 0 1 -1.993 .117l-.007 -.117v-1a1 1 0 0 1 1 -1z"
                      fill="rgb(234, 179, 8)"
                    ></path>
                    <path
                      d="M12 7a5 5 0 1 1 -4.995 5.217l-.005 -.217l.005 -.217a5 5 0 0 1 4.995 -4.783z"
                      fill="rgb(234, 179, 8)"
                    ></path>
                  </svg>
                </span>
              </div>
            </label>
          </div>
        </div>

        {/* User Icon */}
        <button className="ml-10 text-white bg-blue-500 inline-flex items-center justify-center w-7 h-7 min-w-[1.75rem] min-h-[1.75rem] rounded overflow-hidden cursor-pointer">
          <span className="flex items-center justify-center w-full h-full">
            <div className="w-10 h-10 min-w-[2.38rem] rounded-full overflow-hidden">
              <Image
                src="https://ui-avatars.com/api/?name=User"
                className="w-full h-full object-cover"
                alt="User"
              />
            </div>
          </span>
        </button>
      </div>
    </div>
  );
}
