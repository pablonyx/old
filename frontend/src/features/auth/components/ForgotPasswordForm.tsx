export const ForgotPasswordForm = () => {
  return <div>ForgotPasswordForm</div>;
};

// 'use client';
// TODO cleanup
// import { useForm } from 'react-hook-form';
// import { zodResolver } from '@hookform/resolvers/zod';
// import Link from 'next/link';
// import { ResetPasswordRequestSchema, ResetPasswordRequestData } from '../models';
// // import { useRequestPasswordReset } from '../hooks';
// import { Button } from '@/shared/ui/button';
// import { FormField, FormInput } from '@/shared/ui/form-field';

// export const ForgotPasswordForm = () => {
//   const { register, handleSubmit, formState: { errors } } = useForm<ResetPasswordRequestData>({
//     resolver: zodResolver(ResetPasswordRequestSchema),
//     defaultValues: {
//       email: '',
//     },
//   });

//   // const { mutate: requestReset, isPending, isSuccess } = useRequestPasswordReset();

//   const onSubmit = (data: ResetPasswordRequestData) => {
//     requestReset(data);
//   };

//   return (
//     <div className="w-full max-w-md space-y-6 rounded-lg border border-gray-200 bg-white p-8 shadow-sm">
//       <div className="text-center">
//         <h1 className="text-2xl font-bold text-gray-900">Forgot Password</h1>
//         <p className="mt-2 text-sm text-gray-600">
//           We&apos;ll send you a link to reset your password
//         </p>
//       </div>

//       {isSuccess ? (
//         <div className="rounded-md bg-green-50 p-4 text-sm text-green-700">
//           <p>
//             If an account exists with that email, we&apos;ve sent password reset instructions.
//             Please check your inbox.
//           </p>
//           <div className="mt-4 text-center">
//             <Link href="/auth/login" className="text-blue-600 hover:text-blue-800">
//               Return to login
//             </Link>
//           </div>
//         </div>
//       ) : (
//         <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
//           <FormField label="Email">
//             <FormInput
//               id="email"
//               type="email"
//               placeholder="you@example.com"
//               {...register('email')}
//               autoComplete="email"
//             />
//             {errors.email && (
//               <p className="mt-1 text-sm text-red-500">{errors.email.message}</p>
//             )}
//           </FormField>

//           <Button
//             type="submit"
//             className="w-full"
//             disabled={isPending}
//           >
//             {isPending ? 'Sending...' : 'Send Reset Link'}
//           </Button>

//           <div className="mt-4 text-center text-sm">
//             <Link href="/auth/login" className="text-blue-600 hover:text-blue-800">
//               Back to login
//             </Link>
//           </div>
//         </form>
//       )}
//     </div>
//   );
// };
