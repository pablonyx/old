"""AI-powered data generation service for scenario tables."""
import json
import uuid
from datetime import datetime
from typing import Any, Callable, Dict, List, Optional, Tuple

import structlog
from anthropic import AsyncAnthropic

from backend.app.core import settings
from backend.app.features.scenario_tables.schemas import (
    ColumnGenerationSpec,
    GenerationMetadata,
    GenerationProgress,
    ScenarioColumn,
    ScenarioRow,
)

logger = structlog.get_logger(__name__)


class ScenarioDataGenerator:
    """Service for generating scenario table data using AI."""

    def __init__(self) -> None:
        self.client = (
            AsyncAnthropic(api_key=settings.CLAUDE_API_KEY)
            if settings.CLAUDE_API_KEY
            else None
        )

    async def generate_data(
        self,
        columns: List[ScenarioColumn],
        column_specs: Dict[str, ColumnGenerationSpec],
        row_count: int,
        batch_size: int = 10,
        progress_callback: Optional[Callable[[GenerationProgress], Any]] = None,
    ) -> Tuple[List[ScenarioRow], GenerationMetadata]:
        """Generate scenario data using AI.

        Args:
            columns: Column definitions
            column_specs: Generation specifications for each column
            row_count: Number of rows to generate
            batch_size: Number of rows to generate per API call
            progress_callback: Optional callback for progress updates

        Returns:
            Tuple of (generated rows, generation metadata)
        """
        if not self.client:
            raise ValueError("Claude API key not configured")

        # If no columns provided, raise error
        if not columns:
            raise ValueError(
                "No columns defined for scenario table. Please define columns before generating data."
            )

        generated_rows = []
        generated_row_indices = []
        column_prompts = {}

        # Process in batches for better progress tracking
        for batch_start in range(0, row_count, batch_size):
            batch_end = min(batch_start + batch_size, row_count)
            batch_row_count = batch_end - batch_start

            # Build prompt for this batch
            prompt = self._build_generation_prompt(
                columns, column_specs, batch_row_count
            )

            # Store prompts for metadata
            for col_name, spec in column_specs.items():
                column_prompts[col_name] = spec.description

            try:
                # Call Claude API
                response = await self.client.messages.create(
                    model="claude-sonnet-4-20250514",
                    max_tokens=4096,
                    temperature=0.8,  # Higher temperature for more variety
                    system="You are a helpful assistant that generates realistic test data based on specifications. Generate diverse, realistic data suitable for testing scenarios.",
                    messages=[{"role": "user", "content": prompt}],
                )

                # Parse response
                content_block = response.content[0]
                if hasattr(content_block, "text"):
                    content = content_block.text
                else:
                    raise ValueError("Unexpected response format from Claude API")

                # Extract JSON from response (handle potential markdown formatting)
                json_start = content.find("[")
                json_end = content.rfind("]") + 1
                if json_start >= 0 and json_end > json_start:
                    json_str = content[json_start:json_end]
                    batch_data = json.loads(json_str)
                else:
                    raise ValueError("Could not find JSON array in response")

                # Convert to ScenarioRow objects
                for i, row_data in enumerate(batch_data):
                    row_index = batch_start + i
                    scenario_row = ScenarioRow(
                        id=f"scenario-ai-{uuid.uuid4().hex[:8]}",
                        name=f"Scenario {row_index + 1}",
                        enabled=True,
                        data=row_data,
                    )
                    generated_rows.append(scenario_row)
                    generated_row_indices.append(row_index)

                # Report progress
                if progress_callback:
                    await progress_callback(
                        GenerationProgress(
                            job_id="",  # Will be set by caller
                            current_row=batch_end,
                            total_rows=row_count,
                            percentage=(batch_end / row_count) * 100,
                            status="processing",
                            generated_data=generated_rows
                            if batch_end < 50
                            else None,  # Only send preview for small datasets
                        )
                    )

            except Exception as e:
                logger.error(
                    f"Error generating batch {batch_start}-{batch_end}: {str(e)}"
                )
                raise

        # Create metadata
        metadata = GenerationMetadata(
            last_generated_at=datetime.now().isoformat(),
            generated_rows=generated_row_indices,
            column_prompts=column_prompts,
        )

        return generated_rows, metadata

    def _build_generation_prompt(
        self,
        columns: List[ScenarioColumn],
        column_specs: Dict[str, ColumnGenerationSpec],
        row_count: int,
    ) -> str:
        """Build the prompt for data generation."""
        logger.info(f"Building prompt for columns: {[col.name for col in columns]}")
        logger.info(f"Column specs provided: {list(column_specs.keys())}")

        column_descriptions = []

        for column in columns:
            if column.name in column_specs:
                spec = column_specs[column.name]
                desc = f"- {column.name}: {spec.description}"
                if spec.examples:
                    desc += f" (examples: {', '.join(spec.examples[:3])})"
                if column.type != "string":
                    desc += f" [type: {column.type}]"
                if column.required:
                    desc += " [required]"
                column_descriptions.append(desc)
            else:
                # Use column description if no spec provided
                desc = f"- {column.name}: {column.description or 'any value'}"
                if column.type != "string":
                    desc += f" [type: {column.type}]"
                column_descriptions.append(desc)

        prompt = f"""Generate {row_count} rows of test data with the following columns:

{chr(10).join(column_descriptions)}

Requirements:
1. Generate diverse, realistic data that would be useful for testing
2. Each row should be different to provide good test coverage
3. Follow the type constraints (string, number, boolean, etc.)
4. For required fields, always provide a value
5. Make the data coherent - if columns are related, maintain logical relationships

Output the data as a JSON array where each element is an object with keys matching the column names.
Example format:
[
  {{"column1": "value1", "column2": 123, "column3": true}},
  {{"column1": "value2", "column2": 456, "column3": false}}
]

Generate exactly {row_count} rows. Output only the JSON array, no additional text."""

        return prompt

    async def generate_preview(
        self,
        columns: List[ScenarioColumn],
        column_specs: Dict[str, ColumnGenerationSpec],
        preview_count: int = 3,
    ) -> List[Dict[str, Any]]:
        """Generate a preview of data for user confirmation."""
        rows, _ = await self.generate_data(
            columns=columns,
            column_specs=column_specs,
            row_count=preview_count,
            batch_size=preview_count,  # Generate all at once for preview
        )

        return [row.data for row in rows]
