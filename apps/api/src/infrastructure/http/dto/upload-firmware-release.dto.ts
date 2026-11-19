import { IsIn, IsOptional, IsString, Matches, MaxLength } from "class-validator";

/** Campos de texto del multipart de POST /admin/firmware/releases (el binario va en el campo "file"). */
export class UploadFirmwareReleaseDto {
  @IsIn(["central", "charger"])
  target!: string;

  @IsString()
  @Matches(/^[0-9A-Za-z][0-9A-Za-z.+_-]{0,31}$/, { message: "version inválida (ej. 2.0.1)" })
  version!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}
