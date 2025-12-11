'use client';

import React, { useState } from 'react';
import { useDraftSteps } from '../context/DraftSteps';
import { StepDraft, StepType } from '@/generated';
import { BasicLoader } from '@/shared/ui/loader';

export default function TestStepsList() {
  const { draftSteps, addDraftStep } = useDraftSteps();
  const [expandedStep, setExpandedStep] = useState<number | null>(null);
  const [expandedErrors, setExpandedErrors] = useState<Set<number>>(new Set());

  // Handle expanding/collapsing a step
  const toggleExpandStep = (index: number) => {
    setExpandedStep(expandedStep === index ? null : index);
  };

  // Handle expanding/collapsing error details
  const toggleExpandError = (index: number) => {
    setExpandedErrors(prev => {
      const newSet = new Set(prev);
      if (newSet.has(index)) {
        newSet.delete(index);
      } else {
        newSet.add(index);
      }
      return newSet;
    });
  };

  // Handle adding a new step
  const handleAddStep = async () => {
    // Create an empty step as a placeholder
    const newStep: StepDraft = {
      type: StepType.Navigate,
      payload: {
        type: 'NAVIGATE',
        url: '',


      },
      timestamp: new Date()
    };

    await addDraftStep(newStep);
  };

  // Get step status and error information from context
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const getStepStatus = (stepId: string): {
    status: 'idle' | 'running' | 'passed' | 'failed' | 'error';
    error: string | null;
    errorDetails: {
      message?: string;
      suggestion?: string;
      context?: Record<string, any>;
      type?: string;
    } | null;
  } => {
    // This would come from your step execution context
    // For now, we'll simulate it
    return {
      status: 'idle', // 'idle' | 'running' | 'passed' | 'failed' | 'error'
      error: null,
      errorDetails: null
    };
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'running':
        return <BasicLoader size={16} color="#3B82F6" className="inline-block" />;
      case 'passed':
        return <div className="w-4 h-4 bg-green-500 rounded-full flex items-center justify-center">
          <svg className="w-2.5 h-2.5 text-white" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
          </svg>
        </div>;
      case 'failed':
      case 'error':
        return <div className="w-4 h-4 bg-red-500 rounded-full flex items-center justify-center">
          <svg className="w-2.5 h-2.5 text-white" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
          </svg>
        </div>;
      default:
        return <div className="w-4 h-4 border-2 border-gray-300 rounded-full" />;
    }
  };

  const getStepBorderColor = (status: string) => {
    switch (status) {
      case 'running':
        return 'border-blue-300';
      case 'passed':
        return 'border-green-300';
      case 'failed':
      case 'error':
        return 'border-red-300';
      default:
        return 'border-gray-200';
    }
  };

  return (
    <div className="relative h-full overflow-auto">
      <div className="pl-1 relative h-full overflow-auto">
        <div className="px-2 relative h-full overflow-auto">
          <div className="w-full h-full">
            <div className="table">
              <div className="min-h-full pr-2">
                {/* Toolbar Section */}
                <div className="sticky pt-3 z-[51]">
                  <div className="mb-4">
                    <div className="backdrop-blur-lg w-full border-2 border-gray-300 border-solid rounded-lg">
                      <div className="flex w-full items-center justify-between py-1 px-2 gap-2">
                        <div className="flex flex-grow items-center text-sm font-semibold text-neutral-800">
                          <div className="flex items-center">
                            <div className="flex items-center">
                              <div className="flex items-center gap-2">
                                <button className="cursor-pointer pl-5 pr-2 text-center align-middle inline-block w-auto h-7 border-2 border-gray-300 border-solid rounded-lg overflow-hidden">
                                  <span className="flex h-full items-center justify-center overflow-visible">
                                    <span className="flex items-center m-1">
                                      <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        height="14"
                                        viewBox="0 0 24 24"
                                        fill="rgb(33, 37, 41)"
                                        stroke="none"
                                        className="w-3.5 h-3.5"
                                      >
                                        <path
                                          d="M2 5v14c0 .86 1.012 1.318 1.659 .753l8 -7a1 1 0 0 0 0 -1.506l-8 -7c-.647 -.565 -1.659 -.106 -1.659 .753z"
                                          fill="rgb(33, 37, 41)"
                                        ></path>
                                        <path
                                          d="M13 5v14c0 .86 1.012 1.318 1.659 .753l8 -7a1 1 0 0 0 0 -1.506l-8 -7c-.647 -.565 -1.659 -.106 -1.659 .753z"
                                          fill="rgb(33, 37, 41)"
                                        ></path>
                                      </svg>
                                    </span>
                                    <span className="flex items-center h-full overflow-hidden">Preview</span>
                                  </span>
                                </button>
                                <button className="cursor-pointer pl-5 pr-2 text-center align-middle inline-block w-auto h-7 border-2 border-gray-300 border-solid rounded-lg overflow-hidden">
                                  <span className="flex h-full items-center justify-center overflow-visible">
                                    <span className="flex items-center m-1">
                                      <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        height="8"
                                        viewBox="0 0 24 24"
                                        fill="rgb(255, 0, 0)"
                                        stroke="none"
                                        className="w-2 h-2"
                                      >
                                        <path
                                          d="M7 3.34a10 10 0 1 1 -4.995 8.984l-.005 -.324l.005 -.324a10 10 0 0 1 4.995 -8.336z"
                                          fill="rgb(255, 0, 0)"
                                        ></path>
                                      </svg>
                                    </span>
                                    <span className="flex items-center h-full overflow-hidden">Record</span>
                                  </span>
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center py-1 pl-4 rounded-md gap-4 text-neutral-400">
                          <button className="items-center cursor-pointer justify-center inline-flex w-7 h-7 min-w-[1.75rem] min-h-[1.75rem] rounded overflow-hidden">
                            <span className="flex items-center justify-center w-full h-full">
                              <svg
                                xmlns="http://www.w3.org/2000/svg"
                                height="20"
                                viewBox="0 0 24 24"
                                fill="rgb(134, 142, 150)"
                                stroke="none"
                                className="w-5 h-5"
                              >
                                <path
                                  d="M18 3a3 3 0 0 1 2.995 2.824l.005 .176v12a3 3 0 0 1 -2.824 2.995l-.176 .005h-12a3 3 0 0 1 -2.995 -2.824l-.005 -.176v-12a3 3 0 0 1 2.824 -2.995l.176 -.005h12zm1 6h-14v9a1 1 0 0 0 .883 .993l.117 .007h12a1 1 0 0 0 .993 -.883l.007 -.117v-9zm-6.387 3.21l.094 .083l2 2a1 1 0 0 1 -1.32 1.497l-.094 -.083l-1.293 -1.292l-1.293 1.292a1 1 0 0 1 -1.32 .083l-.094 -.083a1 1 0 0 1 -.083 -1.32l.083 -.094l2 -2a1 1 0 0 1 1.32 -.083z"
                                  fill="rgb(134, 142, 150)"
                                ></path>
                              </svg>
                            </span>
                          </button>
                          <button className="items-center cursor-pointer justify-center inline-flex w-7 h-7 min-w-[1.75rem] min-h-[1.75rem] rounded overflow-hidden">
                            <span className="flex items-center justify-center w-full h-full">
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
                                <path d="M10 10m-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0" fill="none" stroke="#868e96"></path>
                                <path d="M21 21l-6 -6" fill="none" stroke="#868e96"></path>
                              </svg>
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Test Steps List */}
                <div className="pb-20 h-full">
                  <div className="h-full">
                    <ul className="list-none h-full">
                      {draftSteps.length > 0 ? (
                        draftSteps.map((step, index) => {
                          const stepStatus = getStepStatus(step.payload.id || '');
                          const isErrorExpanded = expandedErrors.has(index);

                          return (
                            <li key={index} className="list-item">
                              <div className="flex p-1">
                                <div className="w-full">
                                  <div className={`flex-grow border-2 border-solid rounded-md ${getStepBorderColor(stepStatus.status)}`}>
                                    <div
                                      className="flex w-full items-center justify-between py-3 pl-1.5 pr-3 rounded-md bg-zinc-50 cursor-pointer"
                                      onClick={() => toggleExpandStep(index)}
                                    >
                                      <div className="flex items-center w-full text-sm">
                                        <div className="flex items-center font-medium text-stone-600">
                                          <div className="flex items-center justify-center w-5 h-5 p-2">{index + 1}</div>
                                        </div>

                                        {/* Status Icon */}
                                        <div className="flex items-center justify-center w-8 h-8 ml-2">
                                          {getStatusIcon(stepStatus.status)}
                                        </div>

                                        <div
                                          style={{ wordBreak: 'break-word' }}
                                          className="flex items-center flex-grow font-semibold text-stone-800 w-full ml-1.5"
                                        >
                                          {step.type === StepType.Navigate && (
                                            <>
                                              <svg
                                                xmlns="http://www.w3.org/2000/svg"
                                                height="16"
                                                viewBox="0 0 24 24"
                                                fill="rgb(107, 114, 128)"
                                                stroke="none"
                                                className="w-3.5 h-4 mr-1 text-gray-500"
                                              >
                                                <path
                                                  d="M12 2c5.523 0 10 4.477 10 10a10 10 0 0 1 -20 0c0 -5.523 4.477 -10 10 -10zm2 5a3 3 0 0 0 -2.98 2.65l-.015 .174l-.005 .176l.005 .176c.019 .319 .087 .624 .197 .908l.09 .209l-3.5 3.5l-.082 .094a1 1 0 0 0 0 1.226l.083 .094l1.5 1.5l.094 .083a1 1 0 0 0 1.226 0l.094 -.083l.083 -.094a1 1 0 0 0 0 -1.226l-.083 -.094l-.792 -.793l.585 -.585l.793 .792l.094 .083a1 1 0 0 0 1.403 -1.403l-.083 -.094l-.792 -.793l.792 -.792a3 3 0 1 0 1.293 -5.708zm0 2a1 1 0 1 1 0 2a1 1 0 0 1 0 -2z"
                                                  fill="rgb(107, 114, 128)"
                                                ></path>
                                              </svg>
                                              <div className="w-full ml-2">
                                                <div className="w-full">
                                                  <div className="py-1 w-full h-full">
                                                    Go to {step.payload.url?.startsWith('/') ? step.payload.url : `/${step.payload.url || 'path'}`}
                                                  </div>
                                                </div>
                                              </div>
                                            </>
                                          )}

                                          {step.type === StepType.Click && (
                                            <div className="w-full ml-2">
                                              <div className="w-full">
                                                <div className="py-1 w-full h-full">
                                                  Click {step.payload.target?.elementDescriptor || 'element'}
                                                </div>
                                              </div>
                                            </div>
                                          )}

                                          {step.type === StepType.Type && (
                                            <div className="w-full ml-2">
                                              <div className="w-full">
                                                <div className="py-1 w-full h-full">
                                                  Type &quot;{step.payload.value || ''}&quot; in {step.payload.target?.elementDescriptor || 'element'}
                                                </div>
                                              </div>
                                            </div>
                                          )}

                                          {step.type === StepType.AiAssertion && (
                                            <div className="w-full ml-2">
                                              <div className="w-full">
                                                <div className="py-1 w-full h-full">
                                                  Assert: {step.payload.assertion?.description || 'condition'}
                                                </div>
                                              </div>
                                            </div>
                                          )}

                                          {step.type === StepType.ElementCheck && (
                                            <div className="w-full ml-2">
                                              <div className="w-full">
                                                <div className="py-1 w-full h-full">
                                                  Check element: {step.payload.target?.elementDescriptor || 'element'}
                                                </div>
                                              </div>
                                            </div>
                                          )}

                                          {step.type === StepType.Scroll && (
                                            <>
                                              <svg
                                                xmlns="http://www.w3.org/2000/svg"
                                                height="16"
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                stroke="currentColor"
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                strokeWidth="2"
                                                className="w-3.5 h-4 mr-1 text-gray-500"
                                              >
                                                <path d="M12 5v14" />
                                                <path d="m19 12-7 7-7-7" />
                                              </svg>
                                              <div className="w-full ml-2">
                                                <div className="w-full">
                                                  <div className="py-1 w-full h-full">
                                                    Scroll {step.payload.direction || 'down'} {step.payload.targetDescription ? `in ${step.payload.targetDescription}` : 'on page'}
                                                  </div>
                                                </div>
                                              </div>
                                            </>
                                          )}
                                        </div>
                                      </div>
                                      <div className="flex items-center ml-2">
                                        <button className="text-gray-600 items-center justify-center inline-flex w-7 h-7 min-w-[1.75rem] min-h-[1.75rem] rounded overflow-hidden">
                                          <span className="flex items-center justify-center w-full h-full">
                                            <svg
                                              xmlns="http://www.w3.org/2000/svg"
                                              height="15"
                                              viewBox="0 0 24 24"
                                              fill="none"
                                              stroke="currentColor"
                                              strokeLinecap="round"
                                              strokeLinejoin="round"
                                              className="w-3.5 h-3.5"
                                            >
                                              <path
                                                d={expandedStep === index ? "M6 15l6 -6l6 6" : "M6 9l6 6l6 -6"}
                                                fill="none"
                                                stroke="#4b5563"
                                              ></path>
                                            </svg>
                                          </span>
                                        </button>
                                        <div className="flex flex-col py-2 ml-1.5 text-gray-700">
                                          <button className="items-center justify-center inline-flex w-7 h-7 min-w-[1.75rem] min-h-[1.75rem] rounded overflow-hidden">
                                            <span className="flex items-center justify-center w-full h-full">
                                              <svg
                                                xmlns="http://www.w3.org/2000/svg"
                                                height="15"
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                stroke="currentColor"
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                className="w-3.5 h-3.5"
                                              >
                                                <path d="M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" fill="none" stroke="#374151"></path>
                                                <path d="M12 19m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" fill="none" stroke="#374151"></path>
                                                <path d="M12 5m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" fill="none" stroke="#374151"></path>
                                              </svg>
                                            </span>
                                          </button>
                                        </div>
                                      </div>
                                    </div>

                                    {/* Error Banner for Failed Steps */}
                                    {(stepStatus.status === 'failed' || stepStatus.status === 'error') && stepStatus.error && (
                                      <div className="border-t border-red-200 bg-red-50">
                                        <div
                                          className="px-3 py-2 cursor-pointer hover:bg-red-100 transition-colors"
                                          onClick={() => toggleExpandError(index)}
                                        >
                                          <div className="flex items-center gap-2 text-sm">
                                            <svg className="w-4 h-4 text-red-600" fill="currentColor" viewBox="0 0 20 20">
                                              <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                            </svg>
                                            <span className="text-red-800 font-medium truncate">
                                              {stepStatus.error}
                                            </span>
                                            <button className="text-red-600 hover:text-red-800 ml-auto">
                                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={isErrorExpanded ? "M19 9l-7 7-7-7" : "M9 5l7 7-7 7"} />
                                              </svg>
                                            </button>
                                          </div>
                                        </div>

                                        {/* Expanded Error Details */}
                                        {isErrorExpanded && stepStatus.errorDetails && (
                                          <div className="border-t border-red-200 px-3 py-3 bg-white">
                                            <div className="space-y-3 text-sm">
                                              <div>
                                                <h6 className="font-medium text-gray-900 mb-1">Error Details</h6>
                                                <div className="bg-gray-50 p-2 rounded border font-mono text-xs">
                                                  {stepStatus.errorDetails.message || stepStatus.error}
                                                </div>
                                              </div>

                                              {stepStatus.errorDetails.suggestion && (
                                                <div>
                                                  <h6 className="font-medium text-blue-900 mb-1">Suggestion</h6>
                                                  <div className="bg-blue-50 border border-blue-200 p-2 rounded text-blue-800 text-xs">
                                                    {stepStatus.errorDetails.suggestion}
                                                  </div>
                                                </div>
                                              )}

                                              {stepStatus.errorDetails.context && (
                                                <div>
                                                  <h6 className="font-medium text-gray-900 mb-1">Context</h6>
                                                  <div className="bg-gray-50 p-2 rounded border font-mono text-xs overflow-x-auto">
                                                    <pre>{JSON.stringify(stepStatus.errorDetails.context, null, 2)}</pre>
                                                  </div>
                                                </div>
                                              )}
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    )}

                                    {/* Expanded step details */}
                                    {expandedStep === index && (
                                      <div>
                                        <div className="w-full">
                                          <div className="w-full pt-4 pb-3 pl-2 pr-4">
                                            <div className="px-11 pt-2">
                                              <div className="flex flex-col items-start gap-2">
                                                <div className="text-sm text-gray-600">
                                                  {step.type === StepType.Navigate && 'Navigate to URL'}
                                                  {step.type === StepType.Click && 'Click on element'}
                                                  {step.type === StepType.Type && 'Type text into element'}
                                                  {step.type === StepType.AiAssertion && 'AI-powered assertion'}
                                                  {step.type === StepType.ElementCheck && 'Check if element exists'}
                                                </div>
                                                <div className="flex gap-2 text-xs font-semibold text-neutral-800">
                                                  <button className="cursor-pointer pl-5 pr-2 text-center align-middle inline-block w-auto h-6 border-2 border-gray-300 border-solid rounded-lg overflow-hidden">
                                                    <span className="flex h-full items-center justify-center overflow-visible">
                                                      <span className="flex items-center m-1">
                                                        <svg
                                                          xmlns="http://www.w3.org/2000/svg"
                                                          height="8"
                                                          viewBox="0 0 24 24"
                                                          fill="rgb(33, 37, 41)"
                                                          stroke="none"
                                                          className="w-2 h-2"
                                                        >
                                                          <path
                                                            d="M8 5.072a8 8 0 1 1 -3.995 7.213l-.005 -.285l.005 -.285a8 8 0 0 1 3.995 -6.643z"
                                                            fill="rgb(33, 37, 41)"
                                                          ></path>
                                                        </svg>
                                                      </span>
                                                      <span className="flex items-center h-full overflow-hidden">Record</span>
                                                    </span>
                                                  </button>
                                                  <button className="cursor-pointer px-2 text-center align-middle inline-block w-auto h-6 border-2 border-gray-300 border-solid rounded-lg overflow-hidden">
                                                    <span className="flex h-full items-center justify-center overflow-visible">
                                                      <span className="flex items-center h-full overflow-hidden">Delete</span>
                                                    </span>
                                                  </button>
                                                </div>
                                              </div>
                                            </div>
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </li>
                          );
                        })
                      ) : (
                        <li className="list-item">
                          <div className="flex p-1">
                            <div className="w-full">
                              <div className="flex-grow border-2 border-gray-200 border-solid rounded-md">
                                <div className="flex w-full items-center justify-between py-3 pl-1.5 pr-3 rounded-md bg-zinc-50 cursor-pointer">
                                  <div className="flex items-center w-full text-sm">
                                    <div className="flex items-center font-medium text-stone-600">
                                      <div className="flex items-center justify-center w-5 h-5 p-2">1</div>
                                    </div>
                                    <div className="flex items-center flex-grow font-semibold text-stone-800 w-full ml-1.5">
                                      <div className="w-full">
                                        <div className="w-full">
                                          <div className="py-1 w-full h-full">New step</div>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                  <div className="flex items-center ml-2">
                                    <button className="text-gray-600 items-center justify-center inline-flex w-7 h-7 min-w-[1.75rem] min-h-[1.75rem] rounded overflow-hidden">
                                      <span className="flex items-center justify-center w-full h-full">
                                        <svg
                                          xmlns="http://www.w3.org/2000/svg"
                                          height="15"
                                          viewBox="0 0 24 24"
                                          fill="none"
                                          stroke="currentColor"
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                          className="w-3.5 h-3.5"
                                        >
                                          <path d="M6 9l6 6l6 -6" fill="none" stroke="#4b5563"></path>
                                        </svg>
                                      </span>
                                    </button>
                                    <div className="flex flex-col py-2 ml-1.5 text-gray-700">
                                      <button className="items-center justify-center inline-flex w-7 h-7 min-w-[1.75rem] min-h-[1.75rem] rounded overflow-hidden">
                                        <span className="flex items-center justify-center w-full h-full">
                                          <svg
                                            xmlns="http://www.w3.org/2000/svg"
                                            height="15"
                                            viewBox="0 0 24 24"
                                            fill="none"
                                            stroke="currentColor"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            className="w-3.5 h-3.5"
                                          >
                                            <path d="M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" fill="none" stroke="#374151"></path>
                                            <path d="M12 19m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" fill="none" stroke="#374151"></path>
                                            <path d="M12 5m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" fill="none" stroke="#374151"></path>
                                          </svg>
                                        </span>
                                      </button>
                                    </div>
                                  </div>
                                </div>
                                <div>
                                  <div className="w-full">
                                    <div className="w-full pt-4 pb-3 pl-2 pr-4">
                                      <div className="px-11 pt-2">
                                        <div className="flex flex-col items-start gap-2">
                                          <div className="text-sm text-gray-600">No actions</div>
                                          <div className="flex gap-2 text-xs font-semibold text-neutral-800">
                                            <button className="cursor-pointer pl-5 pr-2 text-center align-middle inline-block w-auto h-6 border-2 border-gray-300 border-solid rounded-lg overflow-hidden">
                                              <span className="flex h-full items-center justify-center overflow-visible">
                                                <span className="flex items-center m-1">
                                                  <svg
                                                    xmlns="http://www.w3.org/2000/svg"
                                                    height="8"
                                                    viewBox="0 0 24 24"
                                                    fill="rgb(33, 37, 41)"
                                                    stroke="none"
                                                    className="w-2 h-2"
                                                  >
                                                    <path
                                                      d="M8 5.072a8 8 0 1 1 -3.995 7.213l-.005 -.285l.005 -.285a8 8 0 0 1 3.995 -6.643z"
                                                      fill="rgb(33, 37, 41)"
                                                    ></path>
                                                  </svg>
                                                </span>
                                                <span className="flex items-center h-full overflow-hidden">Record</span>
                                              </span>
                                            </button>
                                            <button className="cursor-pointer px-2 text-center align-middle inline-block w-auto h-6 border-2 border-gray-300 border-solid rounded-lg overflow-hidden">
                                              <span className="flex h-full items-center justify-center overflow-visible">
                                                <span className="flex items-center h-full overflow-hidden">Delete</span>
                                              </span>
                                            </button>
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </li>
                      )}

                      {/* Add Step Button */}
                      <li className="list-item text-sm font-semibold text-blue-500 pb-6">
                        <div className="m-10">
                          <div className="flex justify-center py-1">
                            <button
                              onClick={handleAddStep}
                              className="bg-blue-500/[0.1] cursor-pointer pl-5 pr-2 text-center align-middle inline-block w-auto h-7 mt-6 rounded-lg overflow-hidden"
                            >
                              <span className="flex h-full items-center justify-center overflow-visible">
                                <span className="flex items-center m-1">
                                  <svg
                                    xmlns="http://www.w3.org/2000/svg"
                                    height="15"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    className="w-3.5 h-3.5"
                                  >
                                    <path d="M12 5l0 14" fill="none" stroke="#228be6"></path>
                                    <path d="M5 12l14 0" fill="none" stroke="#228be6"></path>
                                  </svg>
                                </span>
                                <span className="flex items-center h-full overflow-hidden">Add Step</span>
                              </span>
                            </button>
                          </div>
                        </div>
                      </li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
