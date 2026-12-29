import { IsEmail, IsNotEmpty, IsString } from 'class-validator';

export class AddEmailDto {
  @IsEmail()
  @IsNotEmpty()
  email: string;

  @IsString()
  @IsNotEmpty()
  currentPassword: string;
}
