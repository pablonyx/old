// Example usage of useOrganizationVariables hook
import React from 'react';
import { useOrganizationVariables } from '@/features/organizations/hooks';
import { useSessionCtx } from '@/shared/context';

export function OrganizationVariablesExample() {
  const { currentOrg } = useSessionCtx();
  
  // Fetch organization variables, including secrets
  const { data, isLoading, error } = useOrganizationVariables(
    currentOrg?.id || 0,
    true, // includeSecrets
    !!currentOrg?.id // only enable query if we have an org ID
  );

  if (isLoading) return <div>Loading variables...</div>;
  if (error) return <div>Error loading variables: {error.message}</div>;
  if (!data) return null;

  const variables = data.variables || {};
  
  return (
    <div>
      <h2>Organization Variables</h2>
      <ul>
        {Object.entries(variables).map(([name, variable]) => (
          <li key={name}>
            <strong>{name}</strong>: {variable.is_secret ? '***SECRET***' : variable.value}
            {variable.description && <em> - {variable.description}</em>}
          </li>
        ))}
      </ul>
    </div>
  );
}