import { IsInt, IsOptional, IsUUID, Min } from "class-validator";

export class StartOtaDeploymentDto {
  @IsUUID()
  releaseId!: string;

  /** Solo para releases de cargador. Ausente o 0 = todos los cargadores del sitio. */
  @IsOptional()
  @IsInt()
  @Min(0)
  chargerId?: number;
}
