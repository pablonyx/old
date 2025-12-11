import React, { useMemo, useCallback } from 'react';
import ReactFlow, {
  Node,
  Edge,
  Controls,
  Background,
  MiniMap,
  useNodesState,
  useEdgesState,
  Handle,
  Position,
  NodeProps,
  MarkerType,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { Lock, Package, Zap, CheckCircle, XCircle, Clock, AlertCircle, GitBranch } from 'lucide-react';
import { TestListItem, RunStatusEnum } from '@/generated';
import { graphColors } from '../utils/graph-colors';
import { formatStatus, getStatusColorClasses } from '../utils/formatters';
import { EmptyState } from '@shared/ui/empty-state';

interface DependencyGraphProps {
  tests: TestListItem[];
  executionPlan?: number[][];
  onNodeClick?: (testId: number) => void;
}

// Status badge component
const StatusBadge: React.FC<{ status?: RunStatusEnum }> = ({ status }) => {
  if (!status) return null;

  const colorClasses = getStatusColorClasses(status);
  const formattedStatus = formatStatus(status);

  const getStatusIcon = () => {
    switch (status) {
      case RunStatusEnum.Success:
        return <CheckCircle className="w-3 h-3" />;
      case RunStatusEnum.Failed:
        return <XCircle className="w-3 h-3" />;
      case RunStatusEnum.Flaky:
        return <AlertCircle className="w-3 h-3" />;
      default:
        return <Clock className="w-3 h-3" />;
    }
  };

  return (
    <div className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${colorClasses.bg} ${colorClasses.text} ${colorClasses.border} border`}>
      {getStatusIcon()}
      {formattedStatus}
    </div>
  );
};

// Custom node components
const AuthModuleNode: React.FC<NodeProps> = ({ data }) => {
  return (
    <div className={`px-4 py-3 shadow-lg rounded-lg ${graphColors.authModule.bg} border-2 ${graphColors.authModule.border} min-w-[200px] hover:shadow-xl transition-shadow cursor-pointer`}>
      <Handle type="source" position={Position.Right} className="w-3 h-3" />
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Lock className={`w-4 h-4 ${graphColors.authModule.icon}`} />
          <div className={`text-sm font-semibold ${graphColors.authModule.title} truncate`}>{data.label}</div>
        </div>
        <div className="flex items-center justify-between">
          <span className={`text-xs ${graphColors.authModule.subtitle}`}>Auth Module</span>
          {data.status && <StatusBadge status={data.status} />}
        </div>
      </div>
    </div>
  );
};

const DependencyNode: React.FC<NodeProps> = ({ data }) => {
  return (
    <div className={`px-4 py-3 shadow-lg rounded-lg ${graphColors.dependency.bg} border-2 ${graphColors.dependency.border} min-w-[200px] hover:shadow-xl transition-shadow cursor-pointer`}>
      <Handle type="target" position={Position.Left} className="w-3 h-3" />
      <Handle type="source" position={Position.Right} className="w-3 h-3" />
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Package className={`w-4 h-4 ${graphColors.dependency.icon}`} />
          <div className={`text-sm font-semibold ${graphColors.dependency.title} truncate`}>{data.label}</div>
        </div>
        <div className="flex items-center justify-between">
          {data.dependentCount > 0 && (
            <div className={`text-xs ${graphColors.dependency.subtitle} flex items-center gap-1`}>
              <Zap className="w-3 h-3" />
              {data.dependentCount} dependents
            </div>
          )}
          {data.status && <StatusBadge status={data.status} />}
        </div>
      </div>
    </div>
  );
};

const TestNode: React.FC<NodeProps> = ({ data }) => {
  return (
    <div className={`px-4 py-3 shadow-lg rounded-lg ${graphColors.test.bg} border-2 ${graphColors.test.border} min-w-[200px] hover:shadow-xl transition-shadow cursor-pointer`}>
      <Handle type="target" position={Position.Left} className="w-3 h-3" />
      <Handle type="source" position={Position.Right} className="w-3 h-3" />
      <div className="space-y-2">
        <div className={`text-sm font-semibold ${graphColors.test.title} truncate`}>{data.label}</div>
        {data.status && (
          <div className="flex justify-end">
            <StatusBadge status={data.status} />
          </div>
        )}
      </div>
    </div>
  );
};

const nodeTypes = {
  authModule: AuthModuleNode,
  dependency: DependencyNode,
  test: TestNode,
};

export function DependencyGraph({ tests, executionPlan, onNodeClick }: DependencyGraphProps) {
  // Calculate nodes and edges from tests and execution plan
  const { nodes: initialNodes, edges: initialEdges } = useMemo(() => {
    const nodeMap = new Map<number, Node>();
    const edges: Edge[] = [];
    const testMap = new Map(tests.map(t => [parseInt(t.id), t]));

    // First, identify auth modules and tests with many dependents
    const dependentCounts = new Map<number, number>();
    tests.forEach(test => {
      test.dependency_ids?.forEach(depId => {
        dependentCounts.set(depId, (dependentCounts.get(depId) || 0) + 1);
      });
    });

    // Calculate positions based on execution plan or dependencies
    let levels: number[][];
    if (executionPlan && executionPlan.length > 0) {
      levels = executionPlan;
    } else {
      // Fallback: create levels based on dependencies
      const testsByLevel = new Map<number, number[]>();
      const visited = new Set<number>();

      // Level 0: Auth modules
      tests.forEach(test => {
        if (test.is_auth_module) {
          if (!testsByLevel.has(0)) testsByLevel.set(0, []);
          testsByLevel.get(0)!.push(parseInt(test.id));
          visited.add(parseInt(test.id));
        }
      });

      // Level 1: Tests with no dependencies (except auth)
      tests.forEach(test => {
        if (!visited.has(parseInt(test.id)) && (!test.dependency_ids || test.dependency_ids.length === 0)) {
          if (!testsByLevel.has(1)) testsByLevel.set(1, []);
          testsByLevel.get(1)!.push(parseInt(test.id));
          visited.add(parseInt(test.id));
        }
      });

      // Level 2+: Tests with dependencies
      let level = 2;
      while (visited.size < tests.length) {
        const addedInThisLevel = new Set<number>();
        tests.forEach(test => {
          if (!visited.has(parseInt(test.id))) {
            const allDepsVisited = test.dependency_ids?.every(depId => visited.has(depId)) ?? true;
            if (allDepsVisited) {
              if (!testsByLevel.has(level)) testsByLevel.set(level, []);
              testsByLevel.get(level)!.push(parseInt(test.id));
              addedInThisLevel.add(parseInt(test.id));
            }
          }
        });
        addedInThisLevel.forEach(id => visited.add(id));
        if (addedInThisLevel.size === 0) break; // Prevent infinite loop
        level++;
      }

      levels = Array.from(testsByLevel.values());
    }

    // Create nodes with positions
    const nodeSpacing = { x: 300, y: 100 };
    const nodes: Node[] = [];

    levels.forEach((level, levelIndex) => {
      const levelHeight = level.length * nodeSpacing.y;
      const startY = (600 - levelHeight) / 2; // Center vertically assuming 600px height

      level.forEach((testId, index) => {
        const test = testMap.get(testId);
        if (!test) return;

        let nodeType = 'test';
        if (test.is_auth_module) {
          nodeType = 'authModule';
        } else if (dependentCounts.get(testId)! >= 3) {
          nodeType = 'dependency';
        }

        const node: Node = {
          id: String(testId),
          type: nodeType,
          position: {
            x: levelIndex * nodeSpacing.x + 50,
            y: startY + index * nodeSpacing.y,
          },
          data: {
            label: test.name,
            testId: parseInt(test.id),
            dependentCount: dependentCounts.get(testId) || 0,
            status: test.status,
          },
        };

        nodes.push(node);
        nodeMap.set(testId, node);
      });
    });

    // Create edges
    tests.forEach(test => {
      // Note: auth_module_id is not available in TestListItem,
      // so we skip auth module edges for now

      // Add edges for dependencies
      test.dependency_ids?.forEach(depId => {
        if (nodeMap.has(depId)) {
          edges.push({
            id: `dep-${depId}-${test.id}`,
            source: String(depId),
            target: String(test.id),
            type: 'smoothstep',
            style: { stroke: graphColors.edge.default },
            markerEnd: {
              type: MarkerType.ArrowClosed,
              color: graphColors.edge.default,
            },
          });
        }
      });
    });

    return { nodes, edges };
  }, [tests, executionPlan]);

  const [nodes, , onNodesChange] = useNodesState(initialNodes);
  const [edges, , onEdgesChange] = useEdgesState(initialEdges);

  const onNodeClickHandler = useCallback((event: React.MouseEvent, node: Node) => {
    if (onNodeClick && node.data.testId) {
      onNodeClick(node.data.testId);
    }
  }, [onNodeClick]);

  if (tests.length === 0) {
    return (
      <div className="h-[600px] w-full flex items-center justify-center">
        <EmptyState
          icon={GitBranch}
          title="No tests to visualize"
          description="Add tests to your suite to see their dependencies and execution order"
          variant="subtle"
          size="md"
        />
      </div>
    );
  }

  return (
    <div className="h-[600px] w-full">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={onNodeClickHandler}
        nodeTypes={nodeTypes}
        fitView
        attributionPosition="bottom-left"
      >
        <Controls />
        <MiniMap />
        <Background variant={'dots' as any} gap={12} size={1} />
      </ReactFlow>
    </div>
  );
}
